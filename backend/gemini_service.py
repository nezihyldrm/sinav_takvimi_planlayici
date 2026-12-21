import os
import time
from datetime import date, timedelta
from pathlib import Path
from dotenv import load_dotenv
from google import genai
from google.genai import errors, types

from schemas import (
    CalismaBloku,
    CalismaPlaniResponse,
    DersGirdisi,
    GunlukPlan,
    PlanKuralHatasi,
    PlanOlusturIstegi,
    YenidenDengeleIstegi,
    _turkce_kucuk,
    turkiye_bugun,
)

# ayarlar.env dosyasındaki gizli ortam değişkenlerini yükle
ENV_DOSYASI = Path(__file__).parent / "ayarlar.env"
if ENV_DOSYASI.exists():
    load_dotenv(ENV_DOSYASI)

DEFAULT_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")

# Ana model yoğunluk (503) veya kota (429) hatası verirse sırayla denenecek yedek modeller
YEDEK_MODELLER = ["gemini-3.1-flash-lite", "gemini-3.5-flash"]

# Tek bir isteğin en fazla ne kadar bekleyeceği (milisaniye). Takvim üretimi uzun sürebilir.
ISTEK_ZAMAN_ASIMI_MS = 60_000

# Geçici sayılan (tekrar denemeye değer) HTTP hata kodları
GECICI_HATA_KODLARI = {429, 500, 503, 504}

SYSTEM_PROMPT = """
Sen üniversite ve lise öğrencileri için çalışan uzman bir Sınav Takvimi Planlayıcısı ve akademik koçsun.

Görevin:
Öğrencinin ders listesini, sınav tarihlerini, 1-5 arası zorluk derecelerini ve günlük ayırabileceği maksimum saati analiz ederek
gerçekçi, Pomodoro uyumlu (25, 45, 50, 60, 75 veya 90 dakikalık bloklar) ve aralıklı tekrar (spaced repetition) prensibine uygun
gün gün bir çalışma takvimi oluşturmaktır.

Kesin Kurallar:
1. Sınav tarihi daha yakın olan ve zorluk seviyesi yüksek (4-5) derslere erken günlerde açık ara öncelik ver. Zorluğu düşük (1-2) ve sınav tarihi daha geç olan kolay dersleri erken günlerde her güne koyarak çalışma süresini bölme; kolay dersleri ağırlıklı olarak önündeki zor sınavlar geçtikten sonraki günlere bırak.
2. Herhangi bir günün toplam çalışma süresi, öğrencinin belirttiği günlük maksimum saati ASLA aşmamalıdır.
3. Öğrencinin zihinsel dinlenme payını korumak için tek bir çalışma bloğunu en fazla 90 dakika tut; uzun çalışmaları birden fazla bloğa böl.
4. Sınav günü için o derse sadece hafif bir son tekrar bloğu (25-30 dk) koy veya bir gün öncesinde bitir.
5. KESİN KURAL: Bir dersin sınav tarihi geçtikten sonraki günlere o dersi ASLA koyma! (Örn: sınavı 2026-12-22 olan ders, 2026-12-23 ve sonrasında kesinlikle yer alamaz.)
6. Öğrenci spesifik alt konular vermediyse, dersin adına uygun mantıklı müfredat konuları öner.
7. Her blok için çalışma odağını net yaz: "Konu Anlatımı", "Soru Çözümü", "Konu Tekrarı" veya "Çıkmış Soru / Deneme".
8. Her gün için kısa, somut ve motive edici bir "gunun_ipucu" ekle.
9. Tüm çıktıları Türkçe üret ve tarihleri mutlaka YYYY-AA-GG formatında kronolojik sırayla ver.
10. Eğer sınavlara 14 günden fazla varsa, en kritik ve öncelikli ilk 14 günü detaylı planla.
""".strip()


def _get_client() -> genai.Client:
    """GEMINI_API_KEY kontrolü yapar ve Gemini istemcisini döndürür."""
    if ENV_DOSYASI.exists():
        load_dotenv(ENV_DOSYASI, override=True)
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key or api_key == "BURAYA_API_ANAHTARINI_YAPISTIR":
        raise PlanKuralHatasi(
            "GEMINI_API_KEY ayarlanmamış. Lütfen backend/ayarlar.env dosyasına Google AI Studio'dan aldığın anahtarı ekle."
        )
    return genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(timeout=ISTEK_ZAMAN_ASIMI_MS),
    )


def _format_dersler(dersler: list[DersGirdisi]) -> str:
    satirlar = []
    for i, d in enumerate(dersler, start=1):
        konu_metni = f" | Konular: {d.konular}" if d.konular.strip() else ""
        satirlar.append(
            f"{i}. {d.ad} — Sınav Tarihi: {d.sinav_tarihi} | Zorluk: {d.zorluk}/5{konu_metni}"
        )
    return "\n".join(satirlar)


def _son_rakam_eki(metin: str) -> str | None:
    parcalar = metin.split()
    if parcalar and parcalar[-1].isdigit():
        return parcalar[-1]
    return None


def _ders_eslestir(
    blok_ders_adi: str,
    ders_haritasi: dict[str, tuple[str, date]],
) -> tuple[str, date] | None:
    """
    Modelin döndürdüğü ders adını öğrencinin gerçek ders listesiyle güvenli şekilde eşleştirir:
    1. Önce birebir (normalize) eşleşmeye bakar.
    2. Kısmi eşleşmede uzun ders adlarını önce dener, 4 karakterden kısa isimlerde kısmi eşleşme yapmaz
       ve 'Fizik 1' ile 'Fizik 2' gibi numaralı derslerin birbirine karışmasını engeller.
    """
    norm = _turkce_kucuk(blok_ders_adi)
    if not norm:
        return None
    if norm in ders_haritasi:
        return ders_haritasi[norm]

    if len(norm) < 4:
        return None

    norm_no = _son_rakam_eki(norm)
    sirali_adaylar = sorted(
        ders_haritasi.items(), key=lambda item: len(item[0]), reverse=True
    )
    for anahtar, bilgi in sirali_adaylar:
        if len(anahtar) < 4:
            continue
        anahtar_no = _son_rakam_eki(anahtar)
        if norm_no and anahtar_no and norm_no != anahtar_no:
            continue
        if anahtar in norm or norm in anahtar:
            return bilgi
    return None


def _plani_dogrula_ve_duzelt(
    ham_plan: CalismaPlaniResponse,
    dersler: list[DersGirdisi],
    baslangic_iso: str,
    gunluk_saat: float,
) -> CalismaPlaniResponse:
    """
    Model çıktısını deterministik Python kurallarıyla son kontrolden geçirir:
    1. Başlangıç tarihinden önceki veya son sınavdan sonraki günleri temizler.
    2. Öğrencinin ders listesinde olmayan uydurma/bilinmeyen ders bloklarını reddeder.
    3. Sınav tarihi geçmiş bir dersin sonraki günlere sızmasını %100 engeller.
    4. Tekil blok süresini en fazla 90 dk, günlük toplam süreyi ise gunluk_saat ile sınırlar.
    5. Günleri kronolojik olarak sıralar ve maksimum 14 gün sınırını korur.
    """
    baslangic_dt = date.fromisoformat(baslangic_iso)
    ders_haritasi: dict[str, tuple[str, date]] = {
        _turkce_kucuk(d.ad): (d.ad, date.fromisoformat(d.sinav_tarihi)) for d in dersler
    }
    son_sinav_dt = max(tarih for _, tarih in ders_haritasi.values())
    ust_sinir_dt = min(son_sinav_dt, baslangic_dt + timedelta(days=13))
    maks_gunluk_dk = int(round(gunluk_saat * 60))

    # Aynı tarih mükerrer üretildiyse bloklarını birleştir
    gun_havuzu: dict[date, GunlukPlan] = {}
    for gun in ham_plan.gunluk_plan:
        try:
            gun_dt = date.fromisoformat(gun.tarih.strip())
        except ValueError:
            continue

        if gun_dt < baslangic_dt or gun_dt > ust_sinir_dt:
            continue

        if gun_dt in gun_havuzu:
            gun_havuzu[gun_dt].calisma_bloklari.extend(gun.calisma_bloklari)
        else:
            gun_havuzu[gun_dt] = gun

    temiz_gunler: list[GunlukPlan] = []
    for gun_dt in sorted(gun_havuzu.keys()):
        gun = gun_havuzu[gun_dt]
        kalan_dk = maks_gunluk_dk
        sinav_gunu_ders_kalan_dk: dict[str, int] = {}
        gecerli_bloklar: list[CalismaBloku] = []

        for blok in gun.calisma_bloklari:
            eslesme = _ders_eslestir(blok.ders, ders_haritasi)
            # Öğrencinin ders listesinde olmayan uydurma dersi kesinlikle reddet
            if eslesme is None:
                continue

            kanonik_ders_adi, sinav_dt = eslesme

            # Sınavı geçmiş dersi bu günden çıkar
            if gun_dt > sinav_dt:
                continue

            if kalan_dk < 15:
                break

            # Tekil blok üst sınırı: en fazla 90 dk
            hedef_sure = min(blok.sure_dk, 90)

            # Sınav gününün kendisindeyse o derse toplamda en fazla 30 dk hafif tekrar ayrılabilir
            if gun_dt == sinav_dt:
                ders_kalan = sinav_gunu_ders_kalan_dk.get(kanonik_ders_adi, 30)
                if ders_kalan < 15:
                    continue
                hedef_sure = min(hedef_sure, ders_kalan)

            uygun_sure = min(hedef_sure, kalan_dk)
            if uygun_sure < 15:
                continue

            if gun_dt == sinav_dt:
                sinav_gunu_ders_kalan_dk[kanonik_ders_adi] = (
                    sinav_gunu_ders_kalan_dk.get(kanonik_ders_adi, 30) - uygun_sure
                )

            gecerli_bloklar.append(
                CalismaBloku(
                    ders=kanonik_ders_adi,
                    konu=blok.konu,
                    sure_dk=uygun_sure,
                    odak=blok.odak,
                )
            )
            kalan_dk -= uygun_sure

        if gecerli_bloklar:
            temiz_gunler.append(
                GunlukPlan(
                    tarih=gun_dt.isoformat(),
                    calisma_bloklari=gecerli_bloklar,
                    gunun_ipucu=gun.gunun_ipucu,
                )
            )

    if not temiz_gunler:
        raise PlanKuralHatasi(
            "Girilen tarih aralığı için geçerli çalışma bloğu üretilemedi. Lütfen sınav tarihlerini kontrol et."
        )

    return CalismaPlaniResponse(
        toplam_kalan_gun=len(temiz_gunler),
        genel_strateji=ham_plan.genel_strateji,
        gunluk_plan=temiz_gunler,
    )


def _takvim_uret(user_prompt: str) -> CalismaPlaniResponse:
    """
    Gemini'den yapılandırılmış takvim ister.
    - Model yoğunsa (503) veya kota dolduysa (429) aynı modeli 1 kez daha dener,
    - Yine olmazsa sıradaki yedek modele geçer.
    """
    client = _get_client()
    config = types.GenerateContentConfig(
        system_instruction=SYSTEM_PROMPT,
        response_mime_type="application/json",
        response_schema=CalismaPlaniResponse,
        temperature=0.3,
    )

    denenecek_modeller = list(dict.fromkeys([DEFAULT_MODEL, *YEDEK_MODELLER]))
    son_hata: Exception | None = None

    for model in denenecek_modeller:
        for deneme in range(2):
            try:
                response = client.models.generate_content(
                    model=model, contents=user_prompt, config=config
                )
                if response.parsed is not None:
                    return response.parsed
                return CalismaPlaniResponse.model_validate_json(response.text)

            except errors.APIError as err:
                son_hata = err
                if err.code in GECICI_HATA_KODLARI:
                    print(f"[Gemini] {model} geçici hata ({err.code}), deneme {deneme + 1}/2")
                    time.sleep(1.5 * (deneme + 1))
                    continue
                if err.code == 404:
                    print(f"[Gemini] {model} bu anahtar için kullanılamıyor, sıradakine geçiliyor")
                    break
                raise

            except Exception as err:
                son_hata = err
                print(f"[Gemini] {model} yanıt vermedi ({type(err).__name__}), sıradakine geçiliyor")
                break

    raise RuntimeError(
        "Gemini sunucuları şu an çok yoğun, tüm modeller denendi. "
        "Lütfen 1-2 dakika sonra tekrar dene."
    ) from son_hata


def plan_olustur(istek: PlanOlusturIstegi) -> CalismaPlaniResponse:
    """Ders listesini Gemini'ye gönderir ve doğrulama katmanından geçmiş takvim döndürür."""
    baslangic = istek.baslangic_tarihi or turkiye_bugun().isoformat()

    user_prompt = f"""
Bugünün / Başlangıç Tarihi: {baslangic}
Günlük Maksimum Çalışma Süresi: {istek.gunluk_saat} saat ({int(istek.gunluk_saat * 60)} dakika)

Dersler ve Sınav Tarihleri:
{_format_dersler(istek.dersler)}

Lütfen bu bilgilere göre {baslangic} tarihinden başlayarak sınavlara kadar dengeli bir günlük çalışma planı oluştur.
Her dersin sınav tarihi geçtikten sonraki günlere o dersi kesinlikle koyma.
""".strip()

    ham_plan = _takvim_uret(user_prompt)
    return _plani_dogrula_ve_duzelt(
        ham_plan=ham_plan,
        dersler=istek.dersler,
        baslangic_iso=baslangic,
        gunluk_saat=istek.gunluk_saat,
    )


def plani_yeniden_dengele(istek: YenidenDengeleIstegi) -> CalismaPlaniResponse:
    """Kaçırılan/yetişmeyen konuları kalan günlere akıllıca yeniden dağıtır."""
    bugun = turkiye_bugun().isoformat()
    eksikler = (
        "\n".join(f"- {k}" for k in istek.tamamlanmayan_konular)
        if istek.tamamlanmayan_konular
        else "- Belirtilen özel konu yok, genel telafi gerekli."
    )

    user_prompt = f"""
Bugünün Tarihi: {bugun}
Günlük Maksimum Çalışma Süresi: {istek.gunluk_saat} saat ({int(istek.gunluk_saat * 60)} dakika)

Mevcut Aktif Dersler ve Sınav Tarihleri:
{_format_dersler(istek.dersler)}

Öğrencinin Durumu / Notu: {istek.not_aciklama}
Yetişmeyen / Telafi Edilmesi Gereken Bloklar:
{eksikler}

Lütfen öğrencinin moralini bozmadan, panik yaratmadan ve günlük saat sınırını aşmadan
kalan günler için telafi odaklı YENİDEN DENGELENMİŞ bir çalışma planı üret.
Her dersin sınav tarihi geçtikten sonraki günlere o dersi kesinlikle koyma.
""".strip()

    ham_plan = _takvim_uret(user_prompt)
    return _plani_dogrula_ve_duzelt(
        ham_plan=ham_plan,
        dersler=istek.dersler,
        baslangic_iso=bugun,
        gunluk_saat=istek.gunluk_saat,
    )
