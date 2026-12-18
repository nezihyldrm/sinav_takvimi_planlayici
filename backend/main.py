import os
from pathlib import Path
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from gemini_service import DEFAULT_MODEL, plan_olustur, plani_yeniden_dengele
from schemas import CalismaPlaniResponse, PlanOlusturIstegi, YenidenDengeleIstegi

ENV_DOSYASI = Path(__file__).parent / "ayarlar.env"
load_dotenv(ENV_DOSYASI)

app = FastAPI(
    title="Sınav Takvimi Planlayıcı API",
    description="LLM (Gemini) destekli kişiye özel sınav çalışma takvimi arka ucu.",
    version="0.1.0",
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
    """Sunucunun ve API anahtarının hazır olup olmadığını kontrol eder."""
    load_dotenv(ENV_DOSYASI, override=True)
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    api_key_hazir = bool(api_key) and api_key != "BURAYA_API_ANAHTARINI_YAPISTIR"
    return {
        "durum": "calisiyor",
        "model": DEFAULT_MODEL,
        "api_key_hazir": api_key_hazir,
    }


@app.post("/api/plan-olustur", response_model=CalismaPlaniResponse)
def create_plan(istek: PlanOlusturIstegi):
    """Öğrencinin derslerine göre Gemini üzerinden yapılandırılmış çalışma takvimi üretir."""
    try:
        return plan_olustur(istek)
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err))
    except RuntimeError as err:  # Gemini yoğunluk hatası (tüm modeller denendi)
        raise HTTPException(status_code=503, detail=str(err))
    except Exception as err:
        raise HTTPException(
            status_code=500,
            detail=f"Plan oluşturulurken bir hata oluştu: {err}",
        )


@app.post("/api/yeniden-dengele", response_model=CalismaPlaniResponse)
def rebalance_plan(istek: YenidenDengeleIstegi):
    """Kaçırılan günler veya yetişmeyen konular için takvimi yeniden dengeler."""
    try:
        return plani_yeniden_dengele(istek)
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err))
    except RuntimeError as err:  # Gemini yoğunluk hatası (tüm modeller denendi)
        raise HTTPException(status_code=503, detail=str(err))
    except Exception as err:
        raise HTTPException(
            status_code=500,
            detail=f"Plan yeniden dengelenirken bir hata oluştu: {err}",
        )
