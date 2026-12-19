import os
from pathlib import Path
import requests
from dotenv import load_dotenv
from fastapi import HTTPException

ENV_DOSYASI = Path(__file__).parent / "ayarlar.env"
load_dotenv(ENV_DOSYASI)

PLACEHOLDER_SECRET = "BURAYA_SUPABASE_SECRET_KEY_YAPISTIR"


def _ayar_al(ad: str) -> str:
    load_dotenv(ENV_DOSYASI, override=True)
    return os.getenv(ad, "").strip()


def supabase_secret_hazir() -> bool:
    """Backend'in kredi düşebilmesi için SUPABASE_SECRET_KEY ayarlı mı kontrol eder."""
    secret = _ayar_al("SUPABASE_SECRET_KEY")
    return bool(secret) and secret != PLACEHOLDER_SECRET


def _secret_headers() -> dict[str, str]:
    """Modern sb_secret_... ve klasik service_role JWT anahtarlarıyla uyumlu başlıklar."""
    secret = _ayar_al("SUPABASE_SECRET_KEY")
    if not secret or secret == PLACEHOLDER_SECRET:
        raise ValueError(
            "SUPABASE_SECRET_KEY ayarlanmamış. Lütfen backend/ayarlar.env dosyasına "
            "Supabase Panel → Settings → API Keys sayfasından aldığın Secret key değerini yapıştır."
        )
    headers = {"apikey": secret, "Content-Type": "application/json"}
    if not secret.startswith("sb_secret_"):
        headers["Authorization"] = f"Bearer {secret}"
    return headers


def kullaniciyi_dogrula(authorization: str | None) -> dict:
    """
    Frontend'den gelen 'Authorization: Bearer <token>' başlığını Supabase Auth ile doğrular.
    Geçerliyse kullanıcının id, email ve access_token bilgilerini döndürür.
    """
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=401,
            detail="Bu işlem için giriş yapmalısın (oturum jetonu eksik).",
        )

    access_token = authorization.removeprefix("Bearer ").strip()
    supabase_url = _ayar_al("SUPABASE_URL").rstrip("/")
    publishable_key = _ayar_al("SUPABASE_PUBLISHABLE_KEY")

    if not supabase_url or not publishable_key:
        raise HTTPException(
            status_code=500,
            detail="Backend Supabase URL veya Publishable Key ayarlanmamış.",
        )

    try:
        resp = requests.get(
            f"{supabase_url}/auth/v1/user",
            headers={
                "apikey": publishable_key,
                "Authorization": f"Bearer {access_token}",
            },
            timeout=10,
        )
    except requests.RequestException as err:
        raise HTTPException(
            status_code=503,
            detail=f"Supabase kimlik doğrulama sunucusuna ulaşılamadı: {err}",
        )

    if resp.status_code != 200:
        raise HTTPException(
            status_code=401,
            detail="Oturumun geçersiz veya süresi dolmuş. Lütfen çıkış yapıp tekrar giriş yap.",
        )

    user_data = resp.json()
    return {
        "id": user_data["id"],
        "email": user_data.get("email", ""),
        "access_token": access_token,
    }


def kredi_kontrol_et(user_id: str, access_token: str) -> int:
    """Kullanıcının mevcut kredisini (RLS üzerinden) kontrol eder. 0 ise 402 döner."""
    supabase_url = _ayar_al("SUPABASE_URL").rstrip("/")
    publishable_key = _ayar_al("SUPABASE_PUBLISHABLE_KEY")

    try:
        resp = requests.get(
            f"{supabase_url}/rest/v1/profiller",
            params={"id": f"eq.{user_id}", "select": "kredi"},
            headers={
                "apikey": publishable_key,
                "Authorization": f"Bearer {access_token}",
            },
            timeout=10,
        )
    except requests.RequestException as err:
        raise HTTPException(
            status_code=503,
            detail=f"Kredi bilgisi kontrol edilirken bağlantı hatası oluştu: {err}",
        )

    if resp.status_code != 200:
        raise HTTPException(
            status_code=500,
            detail="Kullanıcı kredi bilgisi okunamadı.",
        )

    rows = resp.json()
    if not rows:
        raise HTTPException(
            status_code=404,
            detail="Kullanıcı profili bulunamadı. Lütfen çıkış yapıp yeniden kayıt ol.",
        )

    mevcut_kredi = int(rows[0]["kredi"])
    if mevcut_kredi <= 0:
        raise HTTPException(
            status_code=402,
            detail="Ücretsiz planlama kredin tükendi (0 Kredi).",
        )

    return mevcut_kredi


def kredi_dus(user_id: str) -> int:
    """
    Gemini planı BAŞARIYLA ürettikten sonra atomik Postgres fonksiyonuyla
    kullanıcının kredisini 1 azaltır ve güncel kalan krediyi döndürür.
    """
    supabase_url = _ayar_al("SUPABASE_URL").rstrip("/")
    headers = _secret_headers()

    resp = requests.post(
        f"{supabase_url}/rest/v1/rpc/kredi_dus",
        headers=headers,
        json={"hedef_user_id": user_id},
        timeout=10,
    )

    if resp.status_code != 200:
        raise RuntimeError(
            f"Kredi düşme işlemi başarısız oldu ({resp.status_code}): {resp.text}"
        )

    kalan = resp.json()
    if kalan is None:
        raise HTTPException(
            status_code=402,
            detail="Ücretsiz planlama kredin tükendi (0 Kredi).",
        )

    return int(kalan)
