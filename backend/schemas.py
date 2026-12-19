from pydantic import BaseModel, Field


# --- GİRDİ (REQUEST) ŞEMALARI ---

class DersGirdisi(BaseModel):
    """Öğrencinin forma girdiği tek bir dersin bilgileri."""
    ad: str = Field(..., min_length=1, max_length=100, description="Dersin adı (örn: Algoritmalar)")
    sinav_tarihi: str = Field(..., description="YYYY-AA-GG formatında sınav tarihi")
    zorluk: int = Field(..., ge=1, le=5, description="1 (Çok Kolay) ile 5 (Çok Zor) arası zorluk seviyesi")
    konular: str = Field(default="", max_length=500, description="Varsa çalışılacak alt konular")


class PlanOlusturIstegi(BaseModel):
    """Yeni çalışma takvimi üretmek için Frontend'den gelen istek."""
    dersler: list[DersGirdisi] = Field(..., min_length=1, max_length=12)
    gunluk_saat: float = Field(..., ge=0.5, le=10.0, description="Günlük maksimum çalışma saati (0.5 - 10)")
    baslangic_tarihi: str | None = Field(default=None, description="YYYY-AA-GG formatında başlangıç tarihi")


class YenidenDengeleIstegi(BaseModel):
    """Kaçırılan veya tamamlanamayan konular için yeniden dengeleme isteği."""
    dersler: list[DersGirdisi] = Field(..., min_length=1, max_length=12)
    gunluk_saat: float = Field(..., ge=0.5, le=10.0)
    tamamlanmayan_konular: list[str] = Field(
        default_factory=list,
        description="Yetişmeyen veya kaçırılan ders/konu listesi",
    )
    not_aciklama: str = Field(
        default="Bugün çalışamadım, kalan günlere dengeli şekilde dağıt.",
        max_length=500,
    )


# --- ÇIKTI (RESPONSE / GEMINI STRUCTURED OUTPUT) ŞEMALARI ---

class CalismaBloku(BaseModel):
    """Bir gün içindeki tek bir Pomodoro / çalışma bloğu."""
    ders: str = Field(..., description="Ders adı")
    konu: str = Field(..., description="Çalışılacak spesifik konu veya alt başlık")
    sure_dk: int = Field(..., ge=15, le=180, description="Blok süresi (dakika cinsinden, örn: 25, 50, 75, 90)")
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


class PlanApiYaniti(CalismaPlaniResponse):
    """Frontend'e dönen nihai yanıt (Gemini planı + güncel kalan kredi)."""
    kalan_kredi: int = Field(..., description="İşlem sonrası kullanıcının kalan kredi sayısı")
