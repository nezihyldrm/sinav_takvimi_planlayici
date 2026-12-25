import logging
import os
from pathlib import Path
from dotenv import load_dotenv
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from auth_service import (
    kredi_iade_et,
    kredi_rezerve_et,
    kullanici_bugun_tamamlanan_dk_getir,
    kullaniciyi_dogrula,
    plan_gorev_ozeti_getir,
    rezerve_plani_kaydet,
    supabase_secret_hazir,
)
from gemini_service import plan_olustur, plani_yeniden_dengele
from schemas import (
    PlanApiYaniti,
    PlanKuralHatasi,
    PlanOlusturIstegi,
    YenidenDengeleIstegi,
    turkiye_bugun,
)

logger = logging.getLogger(__name__)

ENV_DOSYASI = Path(__file__).parent / "ayarlar.env"
if ENV_DOSYASI.exists():
    load_dotenv(ENV_DOSYASI)

app = FastAPI(
    title="Sınav Takvimi Planlayıcı API",
    description="LLM (Gemini) destekli kişiye özel sınav çalışma takvimi arka ucu.",
    version="0.4.0",
)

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


def _dogrulama_hatasini_turkcelestir(err: dict) -> str:
    """Standart İngilizce Pydantic doğrulama mesajlarını sade Türkçeye çevirir."""
    err_type = str(err.get("type", ""))
    ctx = err.get("ctx") or {}
    loc = [str(x) for x in (err.get("loc") or []) if x != "body"]
    alan = loc[-1] if loc else "Alan"

    alan_etiketleri = {
        "dersler": "Ders listesi",
        "ad": "Ders adı",
        "konular": "Alt konular",
        "sinav_tarihi": "Sınav tarihi",
        "zorluk": "Zorluk derecesi",
        "gunluk_saat": "Günlük çalışma süresi",
        "baslik": "Plan başlığı",
        "not_aciklama": "Açıklama notu",
        "tamamlanmayan_konular": "Tamamlanmayan konu listesi",
    }
    etiket = alan_etiketleri.get(alan, alan)

    if err_type == "missing":
        return f"{etiket} alanı zorunludur."
    if err_type == "json_invalid":
        return "Gönderilen istek verisi geçerli bir JSON formatında değil."
    if err_type == "too_long":
        limit = ctx.get("max_length", "")
        if alan == "dersler":
            return f"Tek bir planda en fazla {limit} ders ekleyebilirsin."
        return f"{etiket} en fazla {limit} karakter/öğe olabilir."
    if err_type == "too_short":
        limit = ctx.get("min_length", 1)
        if alan == "dersler":
            return "Lütfen en az 1 ders ekle."
        return f"{etiket} en az {limit} karakter olmalıdır."
    if err_type in ("less_than_equal", "less_than"):
        limit = ctx.get("le") or ctx.get("lt")
        return f"{etiket} en fazla {limit} olabilir."
    if err_type in ("greater_than_equal", "greater_than"):
        limit = ctx.get("ge") or ctx.get("gt")
        return f"{etiket} en az {limit} olmalıdır."
    if err_type in ("int_parsing", "float_parsing", "number_type"):
        return f"{etiket} geçerli bir sayı olmalıdır."

    msg = str(err.get("msg", "")).removeprefix("Value error, ").strip()
    if msg and not msg.isascii():
        return msg
    if msg.startswith(("'", "Geçersiz", "Ders", "Başlangıç", "Bu plandaki", "Lütfen")):
        return msg
    return f"{etiket} bilgisi geçersiz. Lütfen kontrol edip tekrar dene."


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(_request: Request, exc: RequestValidationError):
    """Pydantic doğrulama hatalarını her zaman Türkçe metne çevirir."""
    hatalar = exc.errors()
    detay = (
        _dogrulama_hatasini_turkcelestir(hatalar[0])
        if hatalar
        else "Girilen ders veya tarih bilgileri geçersiz."
    )
    return JSONResponse(status_code=400, content={"detail": detay})


@app.get("/api/health")
def health_check():
    """İç yapılandırma veya model detaylarını dışarıya açmadan sade hazırlık durumu döndürür."""
    if ENV_DOSYASI.exists():
        load_dotenv(ENV_DOSYASI, override=True)
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    api_key_hazir = bool(api_key) and api_key != "BURAYA_API_ANAHTARINI_YAPISTIR"
    return {
        "durum": "calisiyor",
        "hazir": bool(api_key_hazir and supabase_secret_hazir()),
    }


@app.post("/api/plan-olustur", response_model=PlanApiYaniti)
def create_plan(
    istek: PlanOlusturIstegi,
    authorization: str | None = Header(default=None),
    x_idempotency_key: str | None = Header(default=None, alias="X-Idempotency-Key"),
):
    """Kimliği doğrulanmış öğrenci için krediyi önce atomik rezerve eder, takvimi üretir ve kaydeder."""
    kullanici = kullaniciyi_dogrula(authorization)

    if not supabase_secret_hazir():
        logger.error("SUPABASE_SECRET_KEY yapılandırılmamış.")
        raise HTTPException(
            status_code=503,
            detail="Sunucu yapılandırması tamamlanmamış. Lütfen daha sonra tekrar dene.",
        )

    rezervasyon = kredi_rezerve_et(
        user_id=kullanici["id"],
        istemci_anahtari=x_idempotency_key,
        baslik=istek.baslik,
        dersler=istek.dersler,
        gunluk_saat=istek.gunluk_saat,
    )
    if rezervasyon["durum"] == "tekrar_yanit":
        return rezervasyon["yanit"]

    anahtar = rezervasyon["anahtar"]
    plan_uretildi = False
    try:
        plan = plan_olustur(istek)
        plan_uretildi = True
        return rezerve_plani_kaydet(
            user_id=kullanici["id"],
            tam_anahtar=anahtar,
            baslik=istek.baslik,
            dersler=istek.dersler,
            gunluk_saat=istek.gunluk_saat,
            plan=plan,
        )
    except HTTPException:
        if not plan_uretildi:
            kredi_iade_et(kullanici["id"], anahtar)
        raise
    except PlanKuralHatasi as err:
        kredi_iade_et(kullanici["id"], anahtar)
        raise HTTPException(status_code=400, detail=str(err))
    except RuntimeError as err:
        kredi_iade_et(kullanici["id"], anahtar)
        raise HTTPException(status_code=503, detail=str(err))
    except Exception:
        kredi_iade_et(kullanici["id"], anahtar)
        logger.exception("Plan oluşturulurken beklenmeyen sunucu hatası.")
        raise HTTPException(
            status_code=500,
            detail="Plan oluşturulurken beklenmeyen bir sunucu hatası oluştu; kredin iade edildi. Lütfen biraz sonra tekrar dene.",
        )


@app.post("/api/yeniden-dengele", response_model=PlanApiYaniti)
def rebalance_plan(
    istek: YenidenDengeleIstegi,
    authorization: str | None = Header(default=None),
    x_idempotency_key: str | None = Header(default=None, alias="X-Idempotency-Key"),
):
    """Mevcut planın biten/kalan bloklarını DB'den doğrulayarak yeniden dengeler."""
    kullanici = kullaniciyi_dogrula(authorization)

    if not supabase_secret_hazir():
        logger.error("SUPABASE_SECRET_KEY yapılandırılmamış.")
        raise HTTPException(
            status_code=503,
            detail="Sunucu yapılandırması tamamlanmamış. Lütfen daha sonra tekrar dene.",
        )

    rezervasyon = kredi_rezerve_et(
        user_id=kullanici["id"],
        istemci_anahtari=x_idempotency_key,
        baslik=istek.baslik,
        dersler=istek.dersler,
        gunluk_saat=istek.gunluk_saat,
    )
    if rezervasyon["durum"] == "tekrar_yanit":
        return rezervasyon["yanit"]

    anahtar = rezervasyon["anahtar"]
    plan_uretildi = False
    try:
        bugun_iso = turkiye_bugun().isoformat()
        if istek.plan_id:
            ozet = plan_gorev_ozeti_getir(
                user_id=kullanici["id"],
                plan_id=istek.plan_id,
                aktif_dersler=istek.dersler,
                bugun_iso=bugun_iso,
            )
            if ozet:
                istek.tamamlanmayan_konular = ozet["tamamlanmayan_konular"]
                istek.tamamlanan_konular = ozet["tamamlanan_konular"]
                istek.bugun_tamamlanan_dk = max(
                    istek.bugun_tamamlanan_dk, ozet["bugun_tamamlanan_dk"]
                )
            else:
                istek.bugun_tamamlanan_dk = max(
                    istek.bugun_tamamlanan_dk,
                    kullanici_bugun_tamamlanan_dk_getir(kullanici["id"], bugun_iso),
                )
        else:
            istek.bugun_tamamlanan_dk = max(
                istek.bugun_tamamlanan_dk,
                kullanici_bugun_tamamlanan_dk_getir(kullanici["id"], bugun_iso),
            )

        plan = plani_yeniden_dengele(istek)
        plan_uretildi = True
        return rezerve_plani_kaydet(
            user_id=kullanici["id"],
            tam_anahtar=anahtar,
            baslik=istek.baslik,
            dersler=istek.dersler,
            gunluk_saat=istek.gunluk_saat,
            plan=plan,
        )
    except HTTPException:
        if not plan_uretildi:
            kredi_iade_et(kullanici["id"], anahtar)
        raise
    except PlanKuralHatasi as err:
        kredi_iade_et(kullanici["id"], anahtar)
        raise HTTPException(status_code=400, detail=str(err))
    except RuntimeError as err:
        kredi_iade_et(kullanici["id"], anahtar)
        raise HTTPException(status_code=503, detail=str(err))
    except Exception:
        kredi_iade_et(kullanici["id"], anahtar)
        logger.exception("Plan yeniden dengelenirken beklenmeyen sunucu hatası.")
        raise HTTPException(
            status_code=500,
            detail="Plan yeniden dengelenirken beklenmeyen bir sunucu hatası oluştu; kredin iade edildi. Lütfen biraz sonra tekrar dene.",
        )
