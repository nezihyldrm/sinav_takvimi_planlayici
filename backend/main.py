import logging
import os
from pathlib import Path
from dotenv import load_dotenv
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from auth_service import (
    kredi_kontrol_et,
    kullaniciyi_dogrula,
    plani_kaydet_ve_kredi_dus,
    supabase_secret_hazir,
)
from gemini_service import DEFAULT_MODEL, plan_olustur, plani_yeniden_dengele
from schemas import PlanApiYaniti, PlanKuralHatasi, PlanOlusturIstegi, YenidenDengeleIstegi

logger = logging.getLogger(__name__)

ENV_DOSYASI = Path(__file__).parent / "ayarlar.env"
if ENV_DOSYASI.exists():
    load_dotenv(ENV_DOSYASI)

app = FastAPI(
    title="Sınav Takvimi Planlayıcı API",
    description="LLM (Gemini) destekli kişiye özel sınav çalışma takvimi arka ucu.",
    version="0.3.0",
)

# Frontend (React/Vite) ile Backend'in güvenli şekilde konuşması için CORS ayarı
ek_adresler = [
    o.strip() for o in os.getenv("ALLOWED_ORIGINS", "").split(",") if o.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        *ek_adresler,
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(_request: Request, exc: RequestValidationError):
    """Pydantic doğrulama hatalarını arayüzün doğrudan gösterebileceği sade Türkçe metne çevirir."""
    mesajlar = []
    for err in exc.errors():
        msg = str(err.get("msg", "")).removeprefix("Value error, ")
        if msg:
            mesajlar.append(msg)
    detay = mesajlar[0] if mesajlar else "Girilen ders veya tarih bilgileri geçersiz."
    return JSONResponse(status_code=400, content={"detail": detay})


@app.get("/api/health")
def health_check():
    """Sunucunun, Gemini API anahtarının ve Supabase secret anahtarının durumunu kontrol eder."""
    if ENV_DOSYASI.exists():
        load_dotenv(ENV_DOSYASI, override=True)
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    api_key_hazir = bool(api_key) and api_key != "BURAYA_API_ANAHTARINI_YAPISTIR"
    return {
        "durum": "calisiyor",
        "model": DEFAULT_MODEL,
        "api_key_hazir": api_key_hazir,
        "supabase_secret_hazir": supabase_secret_hazir(),
    }


@app.post("/api/plan-olustur", response_model=PlanApiYaniti)
def create_plan(
    istek: PlanOlusturIstegi,
    authorization: str | None = Header(default=None),
):
    """Kimliği doğrulanmış öğrenci için takvim üretir ve atomik olarak kaydedip 1 kredi düşer."""
    kullanici = kullaniciyi_dogrula(authorization)
    kredi_kontrol_et(kullanici["id"], kullanici["access_token"])

    if not supabase_secret_hazir():
        raise HTTPException(
            status_code=400,
            detail="SUPABASE_SECRET_KEY eksik. Lütfen backend/ayarlar.env dosyasına ekle.",
        )

    try:
        plan = plan_olustur(istek)
        return plani_kaydet_ve_kredi_dus(
            user_id=kullanici["id"],
            baslik=istek.baslik,
            dersler=istek.dersler,
            gunluk_saat=istek.gunluk_saat,
            plan=plan,
        )
    except HTTPException:
        raise
    except PlanKuralHatasi as err:
        raise HTTPException(status_code=400, detail=str(err))
    except RuntimeError as err:
        raise HTTPException(status_code=503, detail=str(err))
    except Exception:
        logger.exception("Plan oluşturulurken beklenmeyen sunucu hatası.")
        raise HTTPException(
            status_code=500,
            detail="Plan oluşturulurken beklenmeyen bir sunucu hatası oluştu. Lütfen biraz sonra tekrar dene.",
        )


@app.post("/api/yeniden-dengele", response_model=PlanApiYaniti)
def rebalance_plan(
    istek: YenidenDengeleIstegi,
    authorization: str | None = Header(default=None),
):
    """Kaçırılan günler veya yetişmeyen konular için takvimi yeniden dengeler ve atomik kaydeder."""
    kullanici = kullaniciyi_dogrula(authorization)
    kredi_kontrol_et(kullanici["id"], kullanici["access_token"])

    if not supabase_secret_hazir():
        raise HTTPException(
            status_code=400,
            detail="SUPABASE_SECRET_KEY eksik. Lütfen backend/ayarlar.env dosyasına ekle.",
        )

    try:
        plan = plani_yeniden_dengele(istek)
        return plani_kaydet_ve_kredi_dus(
            user_id=kullanici["id"],
            baslik=istek.baslik,
            dersler=istek.dersler,
            gunluk_saat=istek.gunluk_saat,
            plan=plan,
        )
    except HTTPException:
        raise
    except PlanKuralHatasi as err:
        raise HTTPException(status_code=400, detail=str(err))
    except RuntimeError as err:
        raise HTTPException(status_code=503, detail=str(err))
    except Exception:
        logger.exception("Plan yeniden dengelenirken beklenmeyen sunucu hatası.")
        raise HTTPException(
            status_code=500,
            detail="Plan yeniden dengelenirken beklenmeyen bir sunucu hatası oluştu. Lütfen biraz sonra tekrar dene.",
        )
