import logging
import os
import re
import uuid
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
    _turkce_kucuk,
)

logger = logging.getLogger(__name__)

ENV_DOSYASI = Path(__file__).parent / "ayarlar.env"
if ENV_DOSYASI.exists():
    load_dotenv(ENV_DOSYASI)

PLACEHOLDER_SECRET = "BURAYA_SUPABASE_SECRET_KEY_YAPISTIR"
ISTEK_ANAHTARI_DESENI = re.compile(r"^[A-Za-z0-9._:-]{8,80}$")


def _ayar_al(ad: str) -> str:
    if ENV_DOSYASI.exists():
        load_dotenv(ENV_DOSYASI, override=True)
    return os.getenv(ad, "").strip()


def supabase_secret_hazir() -> bool:
    """Backend'in veritabanı RPC çağrısı yapabilmesi için SUPABASE_SECRET_KEY ayarlı mı kontrol eder."""
    secret = _ayar_al("SUPABASE_SECRET_KEY")
    return bool(secret) and secret != PLACEHOLDER_SECRET


def _secret_headers() -> dict[str, str]:
    """Modern sb_secret_... ve klasik service_role JWT anahtarlarıyla uyumlu başlıklar."""
    secret = _ayar_al("SUPABASE_SECRET_KEY")
    if not secret or secret == PLACEHOLDER_SECRET:
        raise PlanKuralHatasi("Sunucu veritabanı yapılandırması eksik.")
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


def _rpc_sonucundan_api_yaniti_uret(
    sonuc: dict,
    nihai_baslik: str,
    dersler: list[DersGirdisi],
    gunluk_saat: float,
    toplam_kalan_gun: int,
    genel_strateji: str,
    gunun_ipuclari: dict[str, str],
    sigmayan_konular: list[str] | None = None,
) -> PlanApiYaniti:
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
        toplam_kalan_gun=toplam_kalan_gun,
        genel_strateji=genel_strateji,
        created_at=str(sonuc.get("created_at", "")),
        kalan_kredi=int(sonuc["kalan_kredi"]),
        gunluk_plan=kayitli_gunler,
        sigmayan_konular=list(sigmayan_konular or []),
    )


def _istek_anahtari_hazirla(user_id: str, istemci_anahtari: str | None) -> str:
    aday = (istemci_anahtari or "").strip()
    if not ISTEK_ANAHTARI_DESENI.match(aday):
        aday = uuid.uuid4().hex
    return f"{user_id}:{aday}"


def kredi_rezerve_et(
    user_id: str,
    istemci_anahtari: str | None,
    baslik: str,
    dersler: list[DersGirdisi],
    gunluk_saat: float,
) -> dict:
    """
    Gemini çağrısından ÖNCE veritabanında atomik olarak:
    - Eşzamanlı üretim kilidini ve dakikalık hız sınırını denetler,
    - Aynı idempotency anahtarıyla tamamlanmış yanıt varsa kredi harcamadan onu döndürür,
    - Aksi halde 1 krediyi güvenli şekilde rezerve eder.
    """
    supabase_url = _ayar_al("SUPABASE_URL").rstrip("/")
    headers = _secret_headers()
    tam_anahtar = _istek_anahtari_hazirla(user_id, istemci_anahtari)

    try:
        resp = requests.post(
            f"{supabase_url}/rest/v1/rpc/kredi_rezerve_et",
            headers=headers,
            json={"hedef_user_id": user_id, "hedef_istek_anahtari": tam_anahtar},
            timeout=10,
        )
    except requests.RequestException:
        logger.exception("Kredi rezervasyonu sırasında Supabase bağlantı hatası.")
        raise HTTPException(
            status_code=503,
            detail="Kredi doğrulama servisine şu an ulaşılamıyor. Lütfen tekrar dene.",
        )

    if resp.status_code != 200:
        logger.error("Kredi rezervasyon hatası (HTTP %s): %s", resp.status_code, resp.text[:200])
        raise HTTPException(
            status_code=500,
            detail="Kredi işlemi başlatılamadı. Lütfen tekrar dene.",
        )

    veri = resp.json() or {}
    durum = veri.get("durum")

    if durum == "rezerve_edildi":
        return {"durum": "rezerve_edildi", "anahtar": tam_anahtar}

    if durum == "tekrar_yanit" and isinstance(veri.get("yanit"), dict):
        # Önceden kaydedilmiş planın kapak bilgilerini de oku ki yanıt tam olsun
        yanit_ham = veri["yanit"]
        plan_id = str(yanit_ham.get("plan_id", ""))
        nihai_baslik = baslik.strip() or _otomatik_baslik_uret(dersler)
        strateji = "Kayıtlı çalışma planın yüklendi."
        ipuclari: dict[str, str] = {}
        toplam_gun = len({str(g.get("tarih")) for g in (yanit_ham.get("gorevler") or [])}) or 1

        try:
            p_resp = requests.get(
                f"{supabase_url}/rest/v1/calisma_planlari",
                params={
                    "id": f"eq.{plan_id}",
                    "user_id": f"eq.{user_id}",
                    "select": "baslik,toplam_kalan_gun,genel_strateji,gunun_ipuclari",
                },
                headers=headers,
                timeout=8,
            )
            if p_resp.status_code == 200 and p_resp.json():
                kapak = p_resp.json()[0]
                nihai_baslik = kapak.get("baslik") or nihai_baslik
                toplam_gun = int(kapak.get("toplam_kalan_gun") or toplam_gun)
                strateji = kapak.get("genel_strateji") or strateji
                ipuclari = kapak.get("gunun_ipuclari") or {}
        except requests.RequestException:
            pass

        api_yaniti = _rpc_sonucundan_api_yaniti_uret(
            sonuc=yanit_ham,
            nihai_baslik=nihai_baslik,
            dersler=dersler,
            gunluk_saat=gunluk_saat,
            toplam_kalan_gun=toplam_gun,
            genel_strateji=strateji,
            gunun_ipuclari=ipuclari,
        )
        return {"durum": "tekrar_yanit", "yanit": api_yaniti}

    if durum in ("devam_ediyor", "eszamanli_kilit"):
        raise HTTPException(
            status_code=429,
            detail="Şu anda zaten hazırlanan bir planın var. Lütfen mevcut işlemin tamamlanmasını bekle.",
        )

    if durum == "hiz_siniri":
        raise HTTPException(
            status_code=429,
            detail="Çok sık plan isteği gönderdin. Lütfen 1 dakika bekleyip tekrar dene.",
        )

    if durum == "kredi_yok":
        raise HTTPException(
            status_code=402,
            detail="Ücretsiz planlama kredin tükendi (0 Kredi).",
        )

    if durum == "kullanici_yok":
        raise HTTPException(
            status_code=404,
            detail="Kullanıcı profili bulunamadı. Lütfen çıkış yapıp tekrar giriş yap.",
        )

    raise HTTPException(
        status_code=400,
        detail="İstek anahtarı doğrulanamadı. Lütfen sayfayı yenileyip tekrar dene.",
    )


def kredi_iade_et(user_id: str, tam_anahtar: str) -> None:
    """Gemini veya doğrulama hatası durumunda rezerve edilmiş 1 krediyi atomik olarak iade eder."""
    supabase_url = _ayar_al("SUPABASE_URL").rstrip("/")
    try:
        headers = _secret_headers()
        resp = requests.post(
            f"{supabase_url}/rest/v1/rpc/kredi_iade_et",
            headers=headers,
            json={"hedef_user_id": user_id, "hedef_istek_anahtari": tam_anahtar},
            timeout=10,
        )
        if resp.status_code != 200:
            logger.error("Kredi iade RPC hatası (HTTP %s): %s", resp.status_code, resp.text[:200])
    except Exception:
        logger.exception("Kredi iadesi sırasında beklenmeyen bağlantı hatası.")


def kullanici_bugun_tamamlanan_dk_getir(user_id: str, bugun_iso: str) -> int:
    """
    Aynı gün birden fazla kez yeniden dengeleme yapılsa bile günlük süre sınırının aşılmaması için
    kullanıcının bugün TÜM planlarında tamamladığı toplam çalışma süresini (dk) okur (O16).
    """
    supabase_url = _ayar_al("SUPABASE_URL").rstrip("/")
    headers = _secret_headers()

    try:
        resp = requests.get(
            f"{supabase_url}/rest/v1/gunluk_gorevler",
            params={
                "user_id": f"eq.{user_id}",
                "tarih": f"eq.{bugun_iso}",
                "tamamlandi": "eq.true",
                "select": "sure_dk",
            },
            headers=headers,
            timeout=10,
        )
    except requests.RequestException:
        logger.warning("Bugünkü tamamlanan toplam süre okunamadı.")
        return 0

    if resp.status_code != 200:
        return 0

    toplam = sum(int(g.get("sure_dk") or 0) for g in (resp.json() or []))
    return min(720, max(0, toplam))


def plan_gorev_ozeti_getir(
    user_id: str,
    plan_id: str,
    aktif_dersler: list[DersGirdisi],
    bugun_iso: str,
) -> dict:
    """
    Yeniden dengelemede konu kaybını ve günlük süre aşımını önlemek için
    mevcut planın tamamlanan/kalan görevlerini ve bugün tüm planlarda çalışılmış dakikayı doğrudan DB'den okur.
    """
    supabase_url = _ayar_al("SUPABASE_URL").rstrip("/")
    headers = _secret_headers()
    tum_planlar_bugun_dk = kullanici_bugun_tamamlanan_dk_getir(user_id, bugun_iso)

    try:
        resp = requests.get(
            f"{supabase_url}/rest/v1/gunluk_gorevler",
            params={
                "plan_id": f"eq.{plan_id}",
                "user_id": f"eq.{user_id}",
                "select": "tarih,ders,konu,sure_dk,tamamlandi",
                "order": "tarih.asc,sira.asc",
            },
            headers=headers,
            timeout=10,
        )
    except requests.RequestException:
        logger.warning("Mevcut plan görevleri okunamadı, istemci listesiyle devam ediliyor.")
        return {}

    if resp.status_code != 200:
        return {}

    gorevler = resp.json() or []
    if not gorevler:
        return {}

    aktif_ad_kumesi = {_turkce_kucuk(d.ad) for d in aktif_dersler}
    tamamlanmayanlar: list[str] = []
    tamamlananlar: list[str] = []
    bugun_tamamlanan_dk = 0

    for g in gorevler:
        tarih_str = str(g.get("tarih") or "")
        ders_adi = str(g.get("ders") or "").strip()
        konu_adi = str(g.get("konu") or "").strip()
        sure_dk = int(g.get("sure_dk") or 0)
        bitti = bool(g.get("tamamlandi"))

        if bitti and tarih_str == bugun_iso:
            bugun_tamamlanan_dk += sure_dk

        # Sınav tarihi geçmiş derslerin bloklarını yeni dengelemeye taşıma
        if _turkce_kucuk(ders_adi) not in aktif_ad_kumesi:
            continue

        satir = f"{ders_adi}: {konu_adi} ({sure_dk} dk)"[:160]
        if bitti:
            if len(tamamlananlar) < 600:
                tamamlananlar.append(satir)
        else:
            if len(tamamlanmayanlar) < 600:
                tamamlanmayanlar.append(satir)

    return {
        "tamamlanmayan_konular": tamamlanmayanlar,
        "tamamlanan_konular": tamamlananlar,
        "bugun_tamamlanan_dk": min(720, max(bugun_tamamlanan_dk, tum_planlar_bugun_dk)),
    }


def rezerve_plani_kaydet(
    user_id: str,
    tam_anahtar: str,
    baslik: str,
    dersler: list[DersGirdisi],
    gunluk_saat: float,
    plan: CalismaPlaniResponse,
) -> PlanApiYaniti:
    """Önceden rezerve edilmiş krediyi kullanarak planı ve görevlerini kaydeder."""
    supabase_url = _ayar_al("SUPABASE_URL").rstrip("/")
    headers = _secret_headers()

    nihai_baslik = baslik.strip() or _otomatik_baslik_uret(dersler)
    gunun_ipuclari = {
        gun.tarih: gun.gunun_ipucu
        for gun in plan.gunluk_plan
        if gun.gunun_ipucu
    }

    gorevler_payload = [
        {
            "tarih": gun.tarih,
            "ders": blok.ders,
            "konu": blok.konu,
            "sure_dk": blok.sure_dk,
            "odak": blok.odak,
            "sira": sira,
        }
        for gun in plan.gunluk_plan
        for sira, blok in enumerate(gun.calisma_bloklari)
    ]

    payload = {
        "hedef_user_id": user_id,
        "hedef_istek_anahtari": tam_anahtar,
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
            f"{supabase_url}/rest/v1/rpc/rezerve_plani_kaydet",
            headers=headers,
            json=payload,
            timeout=15,
        )
    except requests.Timeout:
        logger.exception("Rezerve plan kaydı sırasında Supabase zaman aşımı.")
        raise HTTPException(
            status_code=504,
            detail="Kayıt işlemi zaman aşımına uğradı. Aynı işlem anahtarıyla tekrar denediğinde çift kredi düşmez veya sayfayı yenileyip kontrol edebilirsin.",
        )
    except requests.RequestException:
        logger.exception("Rezerve plan kaydı sırasında Supabase bağlantı hatası.")
        kredi_iade_et(user_id, tam_anahtar)
        raise HTTPException(
            status_code=503,
            detail="Plan veritabanına kaydedilirken bağlantı hatası oluştu; kredin iade edildi. Lütfen tekrar dene.",
        )

    if resp.status_code != 200 or not resp.json():
        logger.error("Rezerve plan kaydı başarısız (HTTP %s): %s", resp.status_code, resp.text[:300])
        kredi_iade_et(user_id, tam_anahtar)
        raise HTTPException(
            status_code=500,
            detail="Plan veritabanına kaydedilemedi; kredin iade edildi, lütfen tekrar dene.",
        )

    return _rpc_sonucundan_api_yaniti_uret(
        sonuc=resp.json(),
        nihai_baslik=nihai_baslik,
        dersler=dersler,
        gunluk_saat=gunluk_saat,
        toplam_kalan_gun=plan.toplam_kalan_gun,
        genel_strateji=plan.genel_strateji,
        gunun_ipuclari=gunun_ipuclari,
        sigmayan_konular=plan.sigmayan_konular,
    )


def plani_kaydet_ve_kredi_dus(
    user_id: str,
    baslik: str,
    dersler: list[DersGirdisi],
    gunluk_saat: float,
    plan: CalismaPlaniResponse,
) -> PlanApiYaniti:
    """Doğrudan tek adımda kayıt + kredi düşme yardımcı fonksiyonu (yerel yönetim betikleri için korunur)."""
    supabase_url = _ayar_al("SUPABASE_URL").rstrip("/")
    headers = _secret_headers()

    nihai_baslik = baslik.strip() or _otomatik_baslik_uret(dersler)
    gunun_ipuclari = {
        gun.tarih: gun.gunun_ipucu
        for gun in plan.gunluk_plan
        if gun.gunun_ipucu
    }

    gorevler_payload = [
        {
            "tarih": gun.tarih,
            "ders": blok.ders,
            "konu": blok.konu,
            "sure_dk": blok.sure_dk,
            "odak": blok.odak,
            "sira": sira,
        }
        for gun in plan.gunluk_plan
        for sira, blok in enumerate(gun.calisma_bloklari)
    ]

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
        logger.error("Atomik plan kaydı başarısız (HTTP %s): %s", resp.status_code, resp.text[:300])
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

    return _rpc_sonucundan_api_yaniti_uret(
        sonuc=sonuc,
        nihai_baslik=nihai_baslik,
        dersler=dersler,
        gunluk_saat=gunluk_saat,
        toplam_kalan_gun=plan.toplam_kalan_gun,
        genel_strateji=plan.genel_strateji,
        gunun_ipuclari=gunun_ipuclari,
    )
