import math
import os
import re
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
    HamCalismaPlaniResponse,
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

# Tek bir Gemini çağrısı zaman aşımı (32 sn) ve tüm yedek denemeler için toplam süre bütçesi (85 sn < Vercel 120 sn)
ISTEK_ZAMAN_ASIMI_MS = 32_000
TOPLAM_SURE_BUTCESI_SN = 85.0

GECICI_HATA_KODLARI = {429, 500, 503, 504}

ROMA_RAKAMLARI = {
    "i": "1",
    "ı": "1",
    "ii": "2",
    "ıı": "2",
    "iii": "3",
    "ııı": "3",
    "iv": "4",
    "ıv": "4",
    "v": "5",
    "vi": "6",
    "vı": "6",
    "vii": "7",
    "vıı": "7",
    "viii": "8",
    "vııı": "8",
    "ix": "9",
    "ıx": "9",
    "x": "10",
}

PROMPT_KONU_SINIRI = 60

GENEL_KONU_KELIMELERI = {
    "konu",
    "konular",
    "konuları",
    "konulari",
    "tekrar",
    "tekrarı",
    "tekrari",
    "calisma",
    "çalışma",
    "çalışması",
    "calismasi",
    "soru",
    "sorular",
    "çözüm",
    "çözümü",
    "cozum",
    "cozumu",
    "genel",
    "temel",
    "ders",
    "bolum",
    "bölüm",
    "unite",
    "ünite",
    "pratik",
    "pratikleri",
    "anlatım",
    "anlatımı",
    "deneme",
}
SURE_SON_EKI_DESENI = re.compile(r"\s*\(\s*\d+\s*dk\.?\s*\)\s*$", re.IGNORECASE)

SYSTEM_PROMPT = """
Sen üniversite ve lise öğrencileri için çalışan uzman bir Sınav Takvimi Planlayıcısı ve akademik koçsun.

Görevin:
Öğrencinin ders listesini, sınav tarihlerini, 1-5 arası zorluk derecelerini ve günlük ayırabileceği maksimum saati analiz ederek
gerçekçi, Pomodoro uyumlu (25, 30, 45, 50, 60, 75 veya 90 dakikalık bloklar) ve aralıklı tekrar (spaced repetition) prensibine uygun
gün gün bir çalışma takvimi oluşturmaktır.

Kesin Kurallar:
1. Sınav tarihi daha yakın olan ve zorluk seviyesi yüksek (4-5) derslere erken günlerde öncelik ver; ancak öğrencinin listesindeki HER aktif derse planlanan pencere içinde mutlaka en az bir çalışma bloğu ayır (hiçbir dersi tamamen dışarıda bırakma).
2. Herhangi bir günün toplam çalışma süresi, öğrencinin belirttiği günlük maksimum saati ASLA aşmamalıdır.
3. Öğrencinin zihinsel dinlenme payını korumak için tek bir çalışma bloğunu en fazla 90 dakika tut; uzun çalışmaları birden fazla bloğa böl.
4. Sınav günü için o derse sadece hafif bir son tekrar bloğu (25-30 dk) koy veya bir gün öncesinde bitir.
5. KESİN KURAL: Bir dersin sınav tarihi geçtikten sonraki günlere o dersi ASLA koyma! (Örn: sınavı 2026-12-22 olan ders, 2026-12-23 ve sonrasında kesinlikle yer alamaz.)
6. Öğrencinin ders adını birebir verilen listedeki şekliyle yaz; listede olmayan ders uydurma.
7. Öğrenci spesifik alt konular vermediyse, dersin adına uygun mantıklı müfredat konuları öner.
8. Her blok için çalışma odağını net yaz: "Konu Anlatımı", "Soru Çözümü", "Konu Tekrarı" veya "Çıkmış Soru / Deneme".
9. Her gün için kısa, somut ve motive edici bir "gunun_ipucu" ekle.
10. Tüm çıktıları Türkçe üret ve tarihleri mutlaka YYYY-AA-GG formatında kronolojik sırayla ver.
11. Eğer sınavlara 14 günden fazla varsa, en kritik ve öncelikli ilk 14 günü detaylı planla.
""".strip()


def _get_client(timeout_ms: int = ISTEK_ZAMAN_ASIMI_MS) -> genai.Client:
    """GEMINI_API_KEY kontrolü yapar ve Gemini istemcisini döndürür."""
    if ENV_DOSYASI.exists():
        load_dotenv(ENV_DOSYASI, override=True)
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key or api_key == "BURAYA_API_ANAHTARINI_YAPISTIR":
        raise PlanKuralHatasi(
            "GEMINI_API_KEY ayarlanmamış. Sunucu yapılandırmasını kontrol et."
        )
    return genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(timeout=timeout_ms),
    )


def _format_dersler(dersler: list[DersGirdisi]) -> str:
    satirlar = []
    for i, d in enumerate(dersler, start=1):
        konu_metni = f" | Konular: {d.konular}" if d.konular.strip() else ""
        satirlar.append(
            f"{i}. {d.ad} — Sınav Tarihi: {d.sinav_tarihi} | Zorluk: {d.zorluk}/5{konu_metni}"
        )
    return "\n".join(satirlar)


def _ders_taban_ve_numara(metin: str) -> tuple[str, str | None]:
    """Ders adını numarasız taban metin ve normalize ders numarası ('1', '2', ...) olarak ayırır."""
    parcalar = [p.strip(".-:") for p in metin.replace("(", " ").replace(")", " ").split()]
    parcalar = [p for p in parcalar if p]
    numaralar: list[str] = []
    kelimeler: list[str] = []
    for p in parcalar:
        if p.isdigit():
            numaralar.append(p)
        elif p in ROMA_RAKAMLARI:
            numaralar.append(ROMA_RAKAMLARI[p])
        else:
            kelimeler.append(p)
    numara = "-".join(numaralar) if numaralar else None
    return " ".join(kelimeler), numara


def _ders_eslestir(
    blok_ders_adi: str,
    ders_haritasi: dict[str, tuple[str, date]],
) -> tuple[str, date] | None:
    """
    Modelin döndürdüğü ders adını öğrencinin gerçek ders listesiyle güvenli şekilde eşleştirir:
    1. Birebir (normalize) eşleşme varsa doğrudan döndürür.
    2. Numara/Romen rakamı eklerinin ('Fizik' vs 'Fizik 1', 'Matematik 2' vs 'Matematik',
       'Fizik I' vs 'Fizik II') birebir aynı olmasını şart koşar.
    3. Kısmi alt-dizge eşleşmesinde 4 karakterden kısa taban isimleri reddeder ve
       birden fazla bağımsız ders eşleşirse belirsizliği reddeder.
    """
    norm = _turkce_kucuk(blok_ders_adi)
    if not norm:
        return None
    if norm in ders_haritasi:
        return ders_haritasi[norm]

    norm_taban, norm_no = _ders_taban_ve_numara(norm)
    if not norm_taban:
        return None

    sirali_adaylar = sorted(
        ders_haritasi.items(), key=lambda item: len(item[0]), reverse=True
    )

    eslesenler: list[tuple[str, tuple[str, date]]] = []
    for anahtar, bilgi in sirali_adaylar:
        anahtar_taban, anahtar_no = _ders_taban_ve_numara(anahtar)
        if not anahtar_taban:
            continue
        # Numaralı ve numarasız derslerin ('Fizik' <-> 'Fizik 1', 'Matematik 2' <-> 'Matematik') karışmasını engelle
        if norm_no != anahtar_no:
            continue
        if norm_taban == anahtar_taban:
            eslesenler.append((anahtar_taban, bilgi))
            continue
        if len(norm_taban) < 4 or len(anahtar_taban) < 4:
            continue
        if anahtar_taban in norm_taban or norm_taban in anahtar_taban:
            eslesenler.append((anahtar_taban, bilgi))

    if not eslesenler:
        return None
    if len(eslesenler) == 1:
        return eslesenler[0][1]

    # En uzun eşleşen ders tabanı diğer tüm adayları kapsıyorsa (örn. 'Organik Kimya' > 'Kimya') belirsizlik yoktur
    en_uzun_taban, en_uzun_bilgi = eslesenler[0]
    if all(diger_taban in en_uzun_taban for diger_taban, _ in eslesenler[1:]):
        return en_uzun_bilgi

    return None


def _eksik_dersleri_tamamla(
    temiz_gunler: list[GunlukPlan],
    dersler: list[DersGirdisi],
    baslangic_dt: date,
    ust_sinir_dt: date,
    maks_gunluk_dk: int,
    bugun_tamamlanan_dk: int,
) -> list[GunlukPlan]:
    """
    Planlanan tarih penceresi içinde sınavı olan (veya tüm aktif derslerden)
    hiç çalışma bloğu alamamış bir ders kalmışsa güvenli şekilde en az 1 blok ekler.
    """
    mevcut_dersler = {
        _turkce_kucuk(b.ders)
        for g in temiz_gunler
        for b in g.calisma_bloklari
    }

    eksik_dersler = [
        d
        for d in sorted(dersler, key=lambda x: x.sinav_tarihi)
        if _turkce_kucuk(d.ad) not in mevcut_dersler
        and date.fromisoformat(d.sinav_tarihi) >= baslangic_dt
    ]
    if not eksik_dersler:
        return temiz_gunler

    gun_haritasi = {date.fromisoformat(g.tarih): g for g in temiz_gunler}

    for ders in eksik_dersler:
        sinav_dt = date.fromisoformat(ders.sinav_tarihi)
        son_uygun_dt = min(sinav_dt, ust_sinir_dt)
        if son_uygun_dt < baslangic_dt:
            continue

        konu_adi = (
            ders.konular.split(",")[0].strip()
            if ders.konular.strip()
            else "Temel Konular ve Soru Çözümü"
        )
        eklendi = False

        # 1. Mevcut günlerde boş kapasite varsa oraya ekle
        for aday_dt in sorted(gun_haritasi.keys()):
            if aday_dt < baslangic_dt or aday_dt > son_uygun_dt:
                continue
            gun = gun_haritasi[aday_dt]
            gun_tavan = (
                max(0, maks_gunluk_dk - bugun_tamamlanan_dk)
                if aday_dt == baslangic_dt
                else maks_gunluk_dk
            )
            mevcut_toplam = sum(b.sure_dk for b in gun.calisma_bloklari)
            bos_dk = gun_tavan - mevcut_toplam
            hedef_dk = min(30, bos_dk)
            if aday_dt == sinav_dt:
                hedef_dk = min(hedef_dk, 30)
            if hedef_dk >= 15:
                gun.calisma_bloklari.append(
                    CalismaBloku(
                        ders=ders.ad,
                        konu=konu_adi,
                        sure_dk=hedef_dk,
                        odak="Konu Tekrarı" if aday_dt == sinav_dt else "Konu Anlatımı",
                    )
                )
                eklendi = True
                break

        if eklendi:
            continue

        # 2. Pencere içinde henüz kullanılmamış bir gün varsa yeni gün aç (maks 14 gün)
        if len(gun_haritasi) < 14:
            imlec = baslangic_dt
            while imlec <= son_uygun_dt:
                if imlec not in gun_haritasi:
                    gun_tavan = (
                        max(0, maks_gunluk_dk - bugun_tamamlanan_dk)
                        if imlec == baslangic_dt
                        else maks_gunluk_dk
                    )
                    hedef_dk = min(30, gun_tavan)
                    if hedef_dk >= 15:
                        gun_haritasi[imlec] = GunlukPlan(
                            tarih=imlec.isoformat(),
                            calisma_bloklari=[
                                CalismaBloku(
                                    ders=ders.ad,
                                    konu=konu_adi,
                                    sure_dk=hedef_dk,
                                    odak="Konu Tekrarı" if imlec == sinav_dt else "Konu Anlatımı",
                                )
                            ],
                            gunun_ipucu="Her derse düzenli temas etmek sınav haftası stresini azaltır.",
                        )
                        eklendi = True
                        break
                imlec += timedelta(days=1)

        if eklendi:
            continue

        # 3. Tüm günler tam doluysa, uygun bir gündeki >= 45 dk bloktan 20 dk ayır
        for aday_dt in sorted(gun_haritasi.keys()):
            if aday_dt < baslangic_dt or aday_dt > son_uygun_dt:
                continue
            gun = gun_haritasi[aday_dt]
            for b in gun.calisma_bloklari:
                if b.sure_dk >= 45:
                    b.sure_dk -= 20
                    gun.calisma_bloklari.append(
                        CalismaBloku(
                            ders=ders.ad,
                            konu=konu_adi,
                            sure_dk=20,
                            odak="Konu Tekrarı",
                        )
                    )
                    eklendi = True
                    break
            if eklendi:
                break

    return [gun_haritasi[dt] for dt in sorted(gun_haritasi.keys())]


def _plani_dogrula_ve_duzelt(
    ham_plan: HamCalismaPlaniResponse | CalismaPlaniResponse,
    dersler: list[DersGirdisi],
    baslangic_iso: str,
    gunluk_saat: float,
    bugun_tamamlanan_dk: int = 0,
) -> CalismaPlaniResponse:
    """
    Model çıktısını deterministik Python kurallarıyla son kontrolden geçirir:
    1. Başlangıç tarihinden önceki veya son sınavdan sonraki günleri temizler.
    2. Öğrencinin ders listesinde olmayan uydurma/bilinmeyen ders bloklarını reddeder.
    3. Sınav tarihi geçmiş bir dersin sonraki günlere sızmasını %100 engeller.
    4. Tekil blok süresini 15-90 dk aralığına kırpar; günlük toplam süreyi gunluk_saat ile sınırlar
       (bugün zaten tamamlanmış süre varsa bugünün kalan kapasitesinden düşer).
    5. Günleri kronolojik olarak sıralar, maksimum 14 gün sınırını ve ders kapsamını korur.
    """
    baslangic_dt = date.fromisoformat(baslangic_iso)
    ders_haritasi: dict[str, tuple[str, date]] = {
        _turkce_kucuk(d.ad): (d.ad, date.fromisoformat(d.sinav_tarihi)) for d in dersler
    }
    son_sinav_dt = max(tarih for _, tarih in ders_haritasi.values())
    ust_sinir_dt = min(son_sinav_dt, baslangic_dt + timedelta(days=13))
    maks_gunluk_dk = int(round(gunluk_saat * 60))

    # Aynı tarih mükerrer üretildiyse bloklarını birleştir (orijinal nesneyi bozmadan kopyala)
    gun_havuzu: dict[date, tuple[list, str]] = {}
    for gun in ham_plan.gunluk_plan:
        tarih_ham = (gun.tarih or "").strip()
        if len(tarih_ham) != 10 or tarih_ham[4] != "-" or tarih_ham[7] != "-":
            continue
        try:
            gun_dt = date.fromisoformat(tarih_ham)
        except ValueError:
            continue

        if gun_dt < baslangic_dt or gun_dt > ust_sinir_dt:
            continue

        if gun_dt in gun_havuzu:
            gun_havuzu[gun_dt][0].extend(gun.calisma_bloklari)
        else:
            gun_havuzu[gun_dt] = (list(gun.calisma_bloklari), gun.gunun_ipucu)

    temiz_gunler: list[GunlukPlan] = []
    for gun_dt in sorted(gun_havuzu.keys()):
        ham_bloklar, ipucu = gun_havuzu[gun_dt]
        kalan_dk = (
            max(0, maks_gunluk_dk - max(0, int(bugun_tamamlanan_dk)))
            if gun_dt == baslangic_dt
            else maks_gunluk_dk
        )
        sinav_gunu_ders_kalan_dk: dict[str, int] = {}
        gecerli_bloklar: list[CalismaBloku] = []

        for blok in ham_bloklar:
            eslesme = _ders_eslestir(blok.ders, ders_haritasi)
            if eslesme is None:
                continue

            kanonik_ders_adi, sinav_dt = eslesme

            if gun_dt > sinav_dt:
                continue

            if kalan_dk < 15:
                break

            # Tekil blok süresini 15-90 dk aralığına güvenle kırp
            hedef_sure = max(15, min(int(blok.sure_dk), 90))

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
                    konu=(blok.konu or "Konu Çalışması").strip()[:450],
                    sure_dk=uygun_sure,
                    odak=(blok.odak or "Konu Çalışması").strip()[:95],
                )
            )
            kalan_dk -= uygun_sure

        if gecerli_bloklar:
            temiz_gunler.append(
                GunlukPlan(
                    tarih=gun_dt.isoformat(),
                    calisma_bloklari=gecerli_bloklar,
                    gunun_ipucu=(ipucu or "Kısa molalarla odaklanmayı sürdür.").strip()[:500],
                )
            )

    if temiz_gunler:
        temiz_gunler = _eksik_dersleri_tamamla(
            temiz_gunler=temiz_gunler,
            dersler=dersler,
            baslangic_dt=baslangic_dt,
            ust_sinir_dt=ust_sinir_dt,
            maks_gunluk_dk=maks_gunluk_dk,
            bugun_tamamlanan_dk=bugun_tamamlanan_dk,
        )

    if not temiz_gunler:
        raise PlanKuralHatasi(
            "Girilen tarih aralığı için geçerli çalışma bloğu üretilemedi. Lütfen sınav tarihlerini ve günlük süreyi kontrol et."
        )

    return CalismaPlaniResponse(
        toplam_kalan_gun=len(temiz_gunler),
        genel_strateji=(ham_plan.genel_strateji or "Öncelikli sınavlara odaklanan dengeli çalışma planı.").strip()[:3500],
        gunluk_plan=temiz_gunler,
    )


def _takvim_uret(user_prompt: str) -> HamCalismaPlaniResponse:
    """
    Gemini'den yapılandırılmış takvim ister.
    Toplam bekleme bütçesi 85 saniye ile sınırlıdır (Vercel 120 sn sınırının altında kalır).
    """
    bitis_zamani = time.monotonic() + TOPLAM_SURE_BUTCESI_SN
    config = types.GenerateContentConfig(
        system_instruction=SYSTEM_PROMPT,
        response_mime_type="application/json",
        response_schema=HamCalismaPlaniResponse,
        temperature=0.3,
    )

    denenecek_modeller = list(dict.fromkeys([DEFAULT_MODEL, *YEDEK_MODELLER]))
    son_hata: Exception | None = None

    for model in denenecek_modeller:
        for deneme in range(2):
            kalan_sn = bitis_zamani - time.monotonic()
            if kalan_sn < 8.0:
                break

            istek_timeout_ms = int(min(ISTEK_ZAMAN_ASIMI_MS, kalan_sn * 1000))
            client = _get_client(timeout_ms=istek_timeout_ms)

            try:
                response = client.models.generate_content(
                    model=model, contents=user_prompt, config=config
                )
                if response.parsed is not None:
                    return response.parsed
                return HamCalismaPlaniResponse.model_validate_json(response.text)

            except errors.APIError as err:
                son_hata = err
                if err.code in GECICI_HATA_KODLARI:
                    print(f"[Gemini] {model} geçici hata ({err.code}), deneme {deneme + 1}/2")
                    uyku_sn = min(1.5 * (deneme + 1), max(0.0, bitis_zamani - time.monotonic() - 8.0))
                    if uyku_sn > 0:
                        time.sleep(uyku_sn)
                    continue
                if err.code == 404:
                    print(f"[Gemini] {model} kullanılamıyor (404), sıradakine geçiliyor")
                    break
                raise

            except Exception as err:
                son_hata = err
                print(f"[Gemini] {model} yanıt vermedi ({type(err).__name__}), sıradakine geçiliyor")
                break

    raise RuntimeError(
        "Yapay zekâ servisi şu an yoğun veya yanıt vermedi. Kredin düşülmedi; lütfen 1 dakika sonra tekrar dene."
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
Listedeki her derse mutlaka çalışma bloğu ayır ve her dersin sınav tarihi geçtikten sonraki günlere o dersi kesinlikle koyma.
""".strip()

    ham_plan = _takvim_uret(user_prompt)
    return _plani_dogrula_ve_duzelt(
        ham_plan=ham_plan,
        dersler=istek.dersler,
        baslangic_iso=baslangic,
        gunluk_saat=istek.gunluk_saat,
    )


def plani_yeniden_dengele(istek: YenidenDengeleIstegi) -> CalismaPlaniResponse:
    """Kaçırılan/yetişmeyen konuları tamamlananları koruyarak kalan günlere yeniden dağıtır."""
    bugun_dt = turkiye_bugun()
    maks_gunluk_dk = int(round(istek.gunluk_saat * 60))
    en_yakin_sinav_dt = min(date.fromisoformat(d.sinav_tarihi) for d in istek.dersler)

    bugun_kalan_kapasite = max(0, maks_gunluk_dk - istek.bugun_tamamlanan_dk)
    yarindan_basla = (
        istek.baslangic_yarindan or bugun_kalan_kapasite < 15
    ) and en_yakin_sinav_dt > bugun_dt

    baslangic_dt = bugun_dt + timedelta(days=1) if yarindan_basla else bugun_dt
    baslangic = baslangic_dt.isoformat()
    etkin_bugun_tamamlanan = 0 if yarindan_basla else istek.bugun_tamamlanan_dk

    modele_giden_eksikler = istek.tamamlanmayan_konular[:PROMPT_KONU_SINIRI]
    tasan_eksikler = [
        " ".join(str(k).split()).strip()
        for k in istek.tamamlanmayan_konular[PROMPT_KONU_SINIRI:]
        if str(k).strip()
    ]
    modele_giden_tamamlananlar = istek.tamamlanan_konular[:PROMPT_KONU_SINIRI]

    eksikler = (
        "\n".join(f"- {k}" for k in modele_giden_eksikler)
        if modele_giden_eksikler
        else "- Belirtilen özel konu yok, aktif dersler için dengeli telafi planı üret."
    )
    tamamlananlar = (
        "\n".join(f"- {k}" for k in modele_giden_tamamlananlar)
        if modele_giden_tamamlananlar
        else "- Henüz tamamlanan blok yok."
    )
    bugun_notu = (
        f"\nÖNEMLİ: Öğrenci bugün ({baslangic}) zaten {etkin_bugun_tamamlanan} dakika çalıştı. "
        f"Bugün için toplam en fazla {max(0, maks_gunluk_dk - etkin_bugun_tamamlanan)} dakika ek çalışma koy!"
        if etkin_bugun_tamamlanan > 0
        else ""
    )

    user_prompt = f"""
Plan Başlangıç Tarihi: {baslangic}
Günlük Maksimum Çalışma Süresi: {istek.gunluk_saat} saat ({maks_gunluk_dk} dakika){bugun_notu}

Mevcut Aktif Dersler ve Sınav Tarihleri:
{_format_dersler(istek.dersler)}

Öğrencinin Durumu / Notu: {istek.not_aciklama}

Daha Önce Tamamlanan Bloklar (Bunları Tekrar Planlama!):
{tamamlananlar}

Yetişmeyen / Kalan ve Yeni Plana Dağıtılması Gereken Bloklar:
{eksikler}

Lütfen tamamlanan konuları tekrar etmeden, kalan konuları {baslangic} tarihinden başlayarak sınavlara kadar
günlük saat sınırını aşmadan dengeli şekilde yeniden dağıt.
Listedeki her aktif derse yer ver ve sınav tarihi geçtikten sonraki günlere o dersi kesinlikle koyma.
""".strip()

    ham_plan = _takvim_uret(user_prompt)
    dogrulanmis = _plani_dogrula_ve_duzelt(
        ham_plan=ham_plan,
        dersler=istek.dersler,
        baslangic_iso=baslangic,
        gunluk_saat=istek.gunluk_saat,
        bugun_tamamlanan_dk=etkin_bugun_tamamlanan,
    )
    modelde_acikta_kalanlar = eksik_konulari_karsilastir(
        beklenen_konular=modele_giden_eksikler,
        uretilen_plan=dogrulanmis,
        dersler=istek.dersler,
    )
    dogrulanmis.sigmayan_konular = [*modelde_acikta_kalanlar, *tasan_eksikler]
    return dogrulanmis


def _kelime_eslesir_mi(hedef_kelime: str, blok_kelime: str) -> bool:
    if hedef_kelime == blok_kelime:
        return True
    # Rakam içeren karma belirteçler ('3nf', '2d', 'c1') birebir eşleşmelidir
    if any(ch.isdigit() for ch in hedef_kelime) or any(ch.isdigit() for ch in blok_kelime):
        return False
    if len(hedef_kelime) >= 5 and len(blok_kelime) >= 5 and hedef_kelime[:5] == blok_kelime[:5]:
        return True
    if len(hedef_kelime) >= 4 and len(blok_kelime) >= 4:
        return hedef_kelime in blok_kelime or blok_kelime in hedef_kelime
    return False


def _konu_belirtecleri_cikar(norm_konu: str) -> tuple[list[str], list[str]]:
    """
    Konu başlığındaki anlamlı kelimeleri ve rakam/Romen rakamı belirteçlerini ('1', '2', '3'...)
    ayrı ayrı çıkarır. Böylece 'Türev 1' yalnızca '1' içeren türev bloğuyla eşleşir, 'Türev 2' veya 'Türev 10' ile karışmaz.
    """
    ham_parcalar = re.findall(r"[0-9a-zçğıöşü]+", norm_konu)
    ozel_kelimeler: list[str] = []
    numaralar: list[str] = []

    for parca in ham_parcalar:
        if parca.isdigit():
            numaralar.append(str(int(parca)))
        elif parca in ROMA_RAKAMLARI:
            numaralar.append(ROMA_RAKAMLARI[parca])
        elif any(ch.isdigit() for ch in parca):
            ozel_kelimeler.append(parca)
        elif len(parca) >= 3 and parca not in GENEL_KONU_KELIMELERI:
            ozel_kelimeler.append(parca)

    return ozel_kelimeler, numaralar


def eksik_konulari_karsilastir(
    beklenen_konular: list[str],
    uretilen_plan: CalismaPlaniResponse,
    dersler: list[DersGirdisi],
) -> list[str]:
    """
    Yeniden dengelemede gönderilen tamamlanmamış konuları üretilen yeni planla karşılaştırır;
    rakam farklarını ('Türev 1, 2, 3') da denetleyerek dışarıda kalan konuları döndürür (K5).
    """
    if not beklenen_konular:
        return []

    ders_haritasi: dict[str, tuple[str, date]] = {
        _turkce_kucuk(d.ad): (d.ad, date.fromisoformat(d.sinav_tarihi)) for d in dersler
    }

    tum_bloklar: list[tuple[str, str, list[str], list[str]]] = []
    ders_bloklari: dict[str, list[tuple[str, str, list[str], list[str]]]] = {}
    for gun in uretilen_plan.gunluk_plan:
        for blok in gun.calisma_bloklari:
            norm_konu = _turkce_kucuk(blok.konu)
            blok_kelimeler, blok_numaralar = _konu_belirtecleri_cikar(norm_konu)
            kayit = (blok.ders, norm_konu, blok_kelimeler, blok_numaralar)
            tum_bloklar.append(kayit)
            ders_bloklari.setdefault(_turkce_kucuk(blok.ders), []).append(kayit)

    sigmayanlar: list[str] = []
    gorulen_etiketler: set[str] = set()

    for ham_satir in beklenen_konular:
        satir = " ".join(str(ham_satir).split()).strip()
        if not satir:
            continue

        suresiz = SURE_SON_EKI_DESENI.sub("", satir).strip()
        hedef_ders_anahtari: str | None = None
        hedef_konu_metni = suresiz

        if ":" in suresiz:
            sol, sag = suresiz.split(":", 1)
            eslesme = _ders_eslestir(sol.strip(), ders_haritasi)
            if eslesme is not None:
                hedef_ders_anahtari = _turkce_kucuk(eslesme[0])
                hedef_konu_metni = sag.strip()

        norm_hedef_konu = _turkce_kucuk(hedef_konu_metni)
        if not norm_hedef_konu:
            continue

        adaylar = (
            ders_bloklari.get(hedef_ders_anahtari, [])
            if hedef_ders_anahtari is not None
            else tum_bloklar
        )

        ozel_kelimeler, hedef_numaralar = _konu_belirtecleri_cikar(norm_hedef_konu)

        karsilandi = False
        if adaylar:
            if not ozel_kelimeler and not hedef_numaralar:
                # Beklenen konu numarasız "Genel Tekrar" / "Soru Çözümü" ise o derse blok ayrılması yeterlidir
                karsilandi = True
            else:
                gerekli_eslesme = (
                    len(ozel_kelimeler)
                    if len(ozel_kelimeler) <= 2
                    else math.ceil(len(ozel_kelimeler) * 0.66)
                )
                for _, norm_blok_konu, blok_kelimeler, blok_numaralar in adaylar:
                    # Rakam/Romen rakamı varsa ('Türev 1' vs 'Türev 2' vs 'Türev 10') birebir tüm rakamlar eşleşmek ZORUNDADIR
                    if hedef_numaralar and not all(
                        num in blok_numaralar for num in hedef_numaralar
                    ):
                        continue

                    if not ozel_kelimeler:
                        karsilandi = True
                        break

                    if not hedef_numaralar and norm_hedef_konu in norm_blok_konu:
                        karsilandi = True
                        break

                    eslesen = sum(
                        1
                        for hk in ozel_kelimeler
                        if any(_kelime_eslesir_mi(hk, bk) for bk in blok_kelimeler)
                    )
                    if eslesen >= gerekli_eslesme:
                        karsilandi = True
                        break

        if not karsilandi:
            anahtar = _turkce_kucuk(suresiz)
            if anahtar not in gorulen_etiketler:
                gorulen_etiketler.add(anahtar)
                sigmayanlar.append(satir)

    return sigmayanlar
