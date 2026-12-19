import os
from pathlib import Path
from dotenv import load_dotenv
from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from auth_service import (
    kredi_dus,
    kredi_kontrol_et,
    kullaniciyi_dogrula,
    supabase_secret_hazir,
)
from gemini_service import DEFAULT_MODEL, plan_olustur, plani_yeniden_dengele
from schemas import PlanApiYaniti, PlanOlusturIstegi, YenidenDengeleIstegi

ENV_DOSYASI = Path(__file__).parent / "ayarlar.env"
load_dotenv(ENV_DOSYASI)

app = FastAPI(
    title="Sınav Takvimi Planlayıcı API",
    description="LLM (Gemini) destekli kişiye özel sınav çalışma takvimi arka ucu.",
    version="0.2.0",
)

# Frontend (React/Vite) ile Backend'in güvenli şekilde konuşması için CORS ayarı
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health_check():
    """Sunucunun, Gemini API anahtarının ve Supabase secret anahtarının durumunu kontrol eder."""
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
    """Kimliği doğrulanmış ve kredisi yeterli öğrenci için çalışma takvimi üretir (1 kredi)."""
    kullanici = kullaniciyi_dogrula(authorization)
    kredi_kontrol_et(kullanici["id"], kullanici["access_token"])

    if not supabase_secret_hazir():
        raise HTTPException(
            status_code=400,
            detail="SUPABASE_SECRET_KEY eksik. Lütfen backend/ayarlar.env dosyasına ekle.",
        )

    try:
        plan = plan_olustur(istek)
        kalan = kredi_dus(kullanici["id"])
        return PlanApiYaniti(**plan.model_dump(), kalan_kredi=kalan)
    except HTTPException:
        raise
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err))
    except RuntimeError as err:
        raise HTTPException(status_code=503, detail=str(err))
    except Exception as err:
        raise HTTPException(
            status_code=500,
            detail=f"Plan oluşturulurken bir hata oluştu: {err}",
        )


@app.post("/api/yeniden-dengele", response_model=PlanApiYaniti)
def rebalance_plan(
    istek: YenidenDengeleIstegi,
    authorization: str | None = Header(default=None),
):
    """Kaçırılan günler veya yetişmeyen konular için takvimi yeniden dengeler (1 kredi)."""
    kullanici = kullaniciyi_dogrula(authorization)
    kredi_kontrol_et(kullanici["id"], kullanici["access_token"])

    if not supabase_secret_hazir():
        raise HTTPException(
            status_code=400,
            detail="SUPABASE_SECRET_KEY eksik. Lütfen backend/ayarlar.env dosyasına ekle.",
        )

    try:
        plan = plani_yeniden_dengele(istek)
        kalan = kredi_dus(kullanici["id"])
        return PlanApiYaniti(**plan.model_dump(), kalan_kredi=kalan)
    except HTTPException:
        raise
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err))
    except RuntimeError as err:
        raise HTTPException(status_code=503, detail=str(err))
    except Exception as err:
        raise HTTPException(
            status_code=500,
            detail=f"Plan yeniden dengelenirken bir hata oluştu: {err}",
        )
