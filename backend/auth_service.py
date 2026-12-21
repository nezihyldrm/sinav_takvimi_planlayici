import logging
import os
from pathlib import Path
import requests
from dotenv import load_dotenv
from fastapi import HTTPException

from schemas import (
    CalismaPlaniResponse,
    DersGirdisi,
    KayitliCalismaBloku,
    KayitliGunlukPlan,
    PlanApiYaniti,
    PlanKuralHatasi,
)

logger = logging.getLogger(__name__)

ENV_DOSYASI = Path(__file__).parent / "ayarlar.env"
if ENV_DOSYASI.exists():
    load_dotenv(ENV_DOSYASI)

PLACEHOLDER_SECRET = "BURAYA_SUPABASE_SECRET_KEY_YAPISTIR"


def _ayar_al(ad: str) -> str:
    if ENV_DOSYASI.exists():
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
        raise PlanKuralHatasi(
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
        logger.error("SUPABASE_URL veya SUPABASE_PUBLISHABLE_KEY eksik.")
        raise HTTPException(
            status_code=500,
            detail="Sunucu kimlik doğrulama yapılandırması eksik.",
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
    except requests.RequestException:
        logger.exception("Supabase Auth sunucusuna bağlanılamadı.")
        raise HTTPException(
            status_code=503,
            detail="Kimlik doğrulama servisine şu an ulaşılamıyor. Lütfen tekrar dene.",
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
    except requests.RequestException:
        logger.exception("Kredi kontrolü sırasında Supabase bağlantı hatası.")
        raise HTTPException(
            status_code=503,
            detail="Kredi bilgisi kontrol edilemedi. Lütfen tekrar dene.",
        )

    if resp.status_code != 200:
        logger.error("Kredi okuma hatası: HTTP %s", resp.status_code)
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


def _otomatik_baslik_uret(dersler: list[DersGirdisi]) -> str:
    adlar = [d.ad for d in dersler if d.ad.strip()]
    if not adlar:
        return "Sınav Çalışma Planı"
    ek = f" (+{len(adlar) - 2})" if len(adlar) > 2 else ""
    return " & ".join(adlar[:2]) + ek


def plani_kaydet_ve_kredi_dus(
    user_id: str,
    baslik: str,
    dersler: list[DersGirdisi],
    gunluk_saat: float,
    plan: CalismaPlaniResponse,
) -> PlanApiYaniti:
    """
    Planı (calisma_planlari + gunluk_gorevler) kaydetme ve 1 kredi düşme işlemini
    tek bir atomik Postgres işleminde (ACID transaction) gerçekleştirir ve
    oluşan görev ID'leriyle birlikte tam PlanApiYaniti nesnesini döndürür.
    """
    supabase_url = _ayar_al("SUPABASE_URL").rstrip("/")
    headers = _secret_headers()

    nihai_baslik = baslik.strip() or _otomatik_baslik_uret(dersler)
    gunun_ipuclari = {
        gun.tarih: gun.gunun_ipucu
        for gun in plan.gunluk_plan
        if gun.gunun_ipucu
    }

    gorevler_payload = []
    for gun in plan.gunluk_plan:
        for sira, blok in enumerate(gun.calisma_bloklari):
            gorevler_payload.append(
                {
                    "tarih": gun.tarih,
                    "ders": blok.ders,
                    "konu": blok.konu,
                    "sure_dk": blok.sure_dk,
                    "odak": blok.odak,
                    "sira": sira,
                }
            )

    payload = {
        "hedef_user_id": user_id,
        "hedef_baslik": nihai_baslik,
        "hedef_dersler": [d.model_dump() for d in dersler],
        "hedef_gunluk_saat": float(gunluk_saat),
        "hedef_toplam_kalan_gun": plan.toplam_kalan_gun,
        "hedef_genel_strateji": plan.genel_strateji,
        "hedef_gunun_ipuclari": gunun_ipuclari,
        "hedef_gorevler": gorevler_payload,
    }

    try:
        resp = requests.post(
            f"{supabase_url}/rest/v1/rpc/plani_kaydet_ve_kredi_dus",
            headers=headers,
            json=payload,
            timeout=15,
        )
    except requests.Timeout:
        logger.exception("Atomik plan kaydı sırasında Supabase zaman aşımı.")
        raise HTTPException(
            status_code=504,
            detail="Kayıt işlemi zaman aşımına uğradı. Tekrar denemeden önce sayfayı yenileyip planının oluşup oluşmadığını kontrol et.",
        )
    except requests.RequestException:
        logger.exception("Atomik plan kaydı sırasında Supabase bağlantı hatası.")
        raise HTTPException(
            status_code=503,
            detail="Plan veritabanına kaydedilirken bağlantı hatası oluştu. Lütfen sayfayı yenileyip tekrar dene.",
        )

    if resp.status_code != 200:
        logger.error(
            "Atomik plan kaydı başarısız (HTTP %s): %s",
            resp.status_code,
            resp.text[:300],
        )
        raise HTTPException(
            status_code=500,
            detail="Plan veritabanına kaydedilemedi; kredin güvende, lütfen tekrar dene.",
        )

    sonuc = resp.json()
    if sonuc is None:
        raise HTTPException(
            status_code=402,
            detail="Ücretsiz planlama kredin tükendi (0 Kredi).",
        )

    # Kaydedilen gerçek görev ID'lerini tarih bazında tekrar günlük plana dönüştür
    gun_haritasi: dict[str, list[KayitliCalismaBloku]] = {}
    for g in sonuc.get("gorevler") or []:
        tarih_str = str(g["tarih"])
        gun_haritasi.setdefault(tarih_str, []).append(
            KayitliCalismaBloku(
                id=str(g["id"]),
                ders=g["ders"],
                konu=g["konu"],
                sure_dk=int(g["sure_dk"]),
                odak=g["odak"],
                tamamlandi=bool(g.get("tamamlandi", False)),
            )
        )

    kayitli_gunler = [
        KayitliGunlukPlan(
            tarih=tarih_str,
            calisma_bloklari=blok_listesi,
            gunun_ipucu=gunun_ipuclari.get(tarih_str, ""),
        )
        for tarih_str, blok_listesi in gun_haritasi.items()
    ]

    plan_id_str = str(sonuc["plan_id"])
    return PlanApiYaniti(
        id=plan_id_str,
        plan_id=plan_id_str,
        baslik=nihai_baslik,
        dersler=dersler,
        gunluk_saat=float(gunluk_saat),
        toplam_kalan_gun=plan.toplam_kalan_gun,
        genel_strateji=plan.genel_strateji,
        created_at=str(sonuc.get("created_at", "")),
        kalan_kredi=int(sonuc["kalan_kredi"]),
        gunluk_plan=kayitli_gunler,
    )
