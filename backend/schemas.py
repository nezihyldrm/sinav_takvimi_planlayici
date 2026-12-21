from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo
from pydantic import BaseModel, Field, field_validator, model_validator

TR_ZAMAN_DILIMI = ZoneInfo("Europe/Istanbul")


class PlanKuralHatasi(Exception):
    """Kullanıcıya doğrudan güvenle gösterilebilecek Türkçe iş kuralı veya yapılandırma hatası."""


def turkiye_bugun() -> date:
    """Sunucu UTC çalışsa bile Türkiye (UTC+3) yerel tarihini döndürür."""
    return datetime.now(TR_ZAMAN_DILIMI).date()


def _turkce_kucuk(metin: str) -> str:
    """Türkçe karakter duyarlı küçük harfe çevirme (mükerrer ders kontrolü için)."""
    return metin.replace("İ", "i").replace("I", "ı").lower().strip()


# --- GİRDİ (REQUEST) ŞEMALARI ---

class DersGirdisi(BaseModel):
    """Öğrencinin forma girdiği tek bir dersin bilgileri."""
    ad: str = Field(..., min_length=1, max_length=100, description="Dersin adı (örn: Algoritmalar)")
    sinav_tarihi: str = Field(..., description="YYYY-AA-GG formatında sınav tarihi")
    zorluk: int = Field(..., ge=1, le=5, description="1 (Çok Kolay) ile 5 (Çok Zor) arası zorluk seviyesi")
    konular: str = Field(default="", max_length=500, description="Varsa çalışılacak alt konular")

    @field_validator("ad")
    @classmethod
    def ad_temizle_ve_dogrula(cls, v: str) -> str:
        temiz = " ".join(v.split())
        if not temiz or not any(ch.isalnum() for ch in temiz):
            raise ValueError("Ders adı boş veya yalnızca özel karakterlerden oluşamaz.")
        return temiz

    @field_validator("sinav_tarihi")
    @classmethod
    def tarih_formati_dogrula(cls, v: str) -> str:
        temiz = v.strip()
        try:
            date.fromisoformat(temiz)
        except ValueError:
            raise ValueError(f"Geçersiz sınav tarihi formatı: '{v}' (YYYY-AA-GG olmalı).")
        return temiz

    @field_validator("konular")
    @classmethod
    def konulari_temizle(cls, v: str) -> str:
        return " ".join(v.split())


def _mukerrer_ders_kontrolu(dersler: list[DersGirdisi]) -> None:
    gorulenler: set[str] = set()
    for d in dersler:
        anahtar = _turkce_kucuk(d.ad)
        if anahtar in gorulenler:
            raise ValueError(
                f"'{d.ad}' dersi birden fazla kez eklenmiş. Aynı dersi tek kartta toplayabilirsin."
            )
        gorulenler.add(anahtar)


def _baslik_temizle_ve_kirp(v: object) -> str:
    if v is None:
        return ""
    temiz = " ".join(str(v).split())
    return temiz[:120]


class PlanOlusturIstegi(BaseModel):
    """Yeni çalışma takvimi üretmek için Frontend'den gelen istek."""
    baslik: str = Field(default="", max_length=120, description="İsteğe bağlı plan başlığı")
    dersler: list[DersGirdisi] = Field(..., min_length=1, max_length=12)
    gunluk_saat: float = Field(..., ge=0.5, le=10.0, description="Günlük maksimum çalışma saati (0.5 - 10)")
    baslangic_tarihi: str | None = Field(default=None, description="YYYY-AA-GG formatında başlangıç tarihi")

    @field_validator("baslik", mode="before")
    @classmethod
    def baslik_kirp(cls, v: object) -> str:
        return _baslik_temizle_ve_kirp(v)

    @model_validator(mode="after")
    def tarih_ve_ders_kurallarini_dogrula(self):
        bugun = turkiye_bugun()
        if self.baslangic_tarihi:
            try:
                referans = date.fromisoformat(self.baslangic_tarihi.strip())
            except ValueError:
                raise ValueError("Geçersiz başlangıç tarihi formatı (YYYY-AA-GG olmalı).")
            if referans < bugun:
                raise ValueError("Başlangıç tarihi geçmişte olamaz.")
            self.baslangic_tarihi = referans.isoformat()
        else:
            referans = bugun

        _mukerrer_ders_kontrolu(self.dersler)

        maks_tarih = referans + timedelta(days=365)
        for d in self.dersler:
            st = date.fromisoformat(d.sinav_tarihi)
            if st < referans:
                raise ValueError(
                    f"'{d.ad}' dersinin sınav tarihi ({d.sinav_tarihi}) geçmişte olamaz."
                )
            if st > maks_tarih:
                raise ValueError(
                    f"'{d.ad}' dersinin sınav tarihi 1 yıldan daha uzak olamaz."
                )
        return self


class YenidenDengeleIstegi(BaseModel):
    """Kaçırılan veya tamamlanamayan konular için yeniden dengeleme isteği."""
    baslik: str = Field(default="", max_length=120, description="İsteğe bağlı plan başlığı")
    dersler: list[DersGirdisi] = Field(..., min_length=1, max_length=12)
    gunluk_saat: float = Field(..., ge=0.5, le=10.0)
    tamamlanmayan_konular: list[str] = Field(
        default_factory=list,
        max_length=15,
        description="Yetişmeyen veya kaçırılan ders/konu listesi (en fazla 15 öğe)",
    )
    not_aciklama: str = Field(
        default="Bugün çalışamadım, kalan günlere dengeli şekilde dağıt.",
        max_length=500,
    )

    @field_validator("tamamlanmayan_konular", mode="before")
    @classmethod
    def tamamlanmayan_konulari_sinirla(cls, v: object) -> list[str]:
        if not isinstance(v, list):
            return []
        temiz: list[str] = []
        for oge in v[:15]:
            metin = str(oge).strip()[:160]
            if metin:
                temiz.append(metin)
        return temiz

    @field_validator("baslik", mode="before")
    @classmethod
    def baslik_kirp(cls, v: object) -> str:
        return _baslik_temizle_ve_kirp(v)

    @model_validator(mode="after")
    def aktif_sinavlari_filtrele_ve_dogrula(self):
        _mukerrer_ders_kontrolu(self.dersler)
        bugun = turkiye_bugun()
        maks_tarih = bugun + timedelta(days=365)

        # Sınav tarihi zaten geçmiş dersleri yeniden dengelemeden otomatik çıkar
        aktif_dersler = [
            d for d in self.dersler if date.fromisoformat(d.sinav_tarihi) >= bugun
        ]
        if not aktif_dersler:
            raise ValueError(
                "Bu plandaki tüm sınavların tarihi geçmiş; yeniden dengelenecek aktif sınav kalmamış."
            )

        for d in aktif_dersler:
            if date.fromisoformat(d.sinav_tarihi) > maks_tarih:
                raise ValueError(
                    f"'{d.ad}' dersinin sınav tarihi 1 yıldan daha uzak olamaz."
                )

        self.dersler = aktif_dersler
        return self


# --- ÇIKTI (RESPONSE / GEMINI STRUCTURED OUTPUT) ŞEMALARI ---

class CalismaBloku(BaseModel):
    """Bir gün içindeki tek bir Pomodoro / çalışma bloğu."""
    ders: str = Field(..., description="Ders adı")
    konu: str = Field(..., description="Çalışılacak spesifik konu veya alt başlık")
    sure_dk: int = Field(..., ge=15, le=90, description="Blok süresi (15-90 dakika arası, örn: 25, 45, 60, 75, 90)")
    odak: str = Field(..., description="Çalışma türü (örn: Konu Anlatımı, Soru Çözümü, Konu Tekrarı, Deneme)")


class GunlukPlan(BaseModel):
    """Tek bir güne ait çalışma programı."""
    tarih: str = Field(..., description="YYYY-AA-GG formatında tarih")
    calisma_bloklari: list[CalismaBloku]
    gunun_ipucu: str = Field(..., description="O güne özel kısa, motive edici ve pratik çalışma ipucu")


class CalismaPlaniResponse(BaseModel):
    """Gemini'den dönmesini zorunlu kıldığımız ana JSON şeması."""
    toplam_kalan_gun: int = Field(..., description="İlk günden son sınava kadar planlanan toplam gün sayısı")
    genel_strateji: str = Field(..., description="Tüm sınav dönemine yönelik 1-2 cümlelik genel strateji özeti")
    gunluk_plan: list[GunlukPlan]


class KayitliCalismaBloku(CalismaBloku):
    """Veritabanına kaydedilmiş, gerçek UUID id'sine sahip çalışma bloğu."""
    id: str = Field(..., description="gunluk_gorevler.id UUID değeri")
    tamamlandi: bool = Field(default=False, description="Görev tamamlandı mı")


class KayitliGunlukPlan(BaseModel):
    """Kaydedilmiş görev bloklarını içeren günlük çalışma programı."""
    tarih: str = Field(..., description="YYYY-AA-GG formatında tarih")
    calisma_bloklari: list[KayitliCalismaBloku]
    gunun_ipucu: str = Field(..., description="O güne özel çalışma ipucu")


class PlanApiYaniti(BaseModel):
    """
    Frontend'e tek seferde dönen tam kayıtlı plan yanıtı.
    Frontend'in ikinci bir planDetayGetir isteği atmasına gerek bırakmaz.
    """
    id: str = Field(..., description="calisma_planlari.id değeri (arayüz uyumu için)")
    plan_id: str = Field(..., description="calisma_planlari.id değeri")
    baslik: str = Field(..., description="Kaydedilen planın başlığı")
    dersler: list[DersGirdisi]
    gunluk_saat: float
    toplam_kalan_gun: int
    genel_strateji: str
    created_at: str
    kalan_kredi: int = Field(..., description="İşlem sonrası kullanıcının kalan kredi sayısı")
    gunluk_plan: list[KayitliGunlukPlan]
