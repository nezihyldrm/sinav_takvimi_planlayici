import os
import time
from datetime import date
from pathlib import Path
from dotenv import load_dotenv
from google import genai
from google.genai import errors, types

from schemas import CalismaPlaniResponse, PlanOlusturIstegi, YenidenDengeleIstegi

# ayarlar.env dosyasındaki gizli ortam değişkenlerini yükle
ENV_DOSYASI = Path(__file__).parent / "ayarlar.env"
load_dotenv(ENV_DOSYASI)

DEFAULT_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")

# Ana model yoğunluk (503) veya kota (429) hatası verirse sırayla denenecek yedek modeller
# (Senin API anahtarınla test edildi: 3.1-flash-lite hızlı, 3.5-flash daha yavaş ama güçlü)
YEDEK_MODELLER = ["gemini-3.1-flash-lite", "gemini-3.5-flash"]

# Tek bir isteğin en fazla ne kadar bekleyeceği (milisaniye). Takvim üretimi uzun sürebilir.
ISTEK_ZAMAN_ASIMI_MS = 60_000

# Geçici sayılan (tekrar denemeye değer) HTTP hata kodları
GECICI_HATA_KODLARI = {429, 500, 503, 504}

SYSTEM_PROMPT = """
Sen üniversite ve lise öğrencileri için çalışan uzman bir Sınav Takvimi Planlayıcısı ve akademik koçsun.

Görevin:
Öğrencinin ders listesini, sınav tarihlerini, 1-5 arası zorluk derecelerini ve günlük ayırabileceği maksimum saati analiz ederek
gerçekçi, Pomodoro uyumlu (25, 50, 75 veya 90 dakikalık bloklar) ve aralıklı tekrar (spaced repetition) prensibine uygun
gün gün bir çalışma takvimi oluşturmaktır.

Kesin Kurallar:
1. Sınav tarihi daha yakın olan ve zorluk seviyesi yüksek (4-5) derslere orantılı olarak daha fazla zaman ayır.
2. Herhangi bir günün toplam çalışma süresi, öğrencinin belirttiği günlük maksimum saati ASLA aşmamalıdır.
3. Sınav günü için o derse sadece hafif bir son tekrar bloğu (25-30 dk) koy veya bir gün öncesinde bitir.
4. Öğrenci spesifik alt konular vermediyse, dersin adına uygun mantıklı müfredat konuları öner.
5. Her blok için çalışma odağını net yaz: "Konu Anlatımı", "Soru Çözümü", "Konu Tekrarı" veya "Çıkmış Soru / Deneme".
6. Her gün için kısa, somut ve motive edici bir "gunun_ipucu" ekle.
7. Tüm çıktıları Türkçe üret ve tarihleri mutlaka YYYY-AA-GG formatında ver.
8. Eğer sınavlara 14 günden fazla varsa, en kritik ve öncelikli ilk 14 günü detaylı planla.
""".strip()


def _get_client() -> genai.Client:
    """GEMINI_API_KEY kontrolü yapar ve Gemini istemcisini döndürür."""
    load_dotenv(ENV_DOSYASI, override=True)
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key or api_key == "BURAYA_API_ANAHTARINI_YAPISTIR":
        raise ValueError(
            "GEMINI_API_KEY ayarlanmamış. Lütfen backend/ayarlar.env dosyasına Google AI Studio'dan aldığın anahtarı ekle."
        )
    return genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(timeout=ISTEK_ZAMAN_ASIMI_MS),
    )


def _format_dersler(dersler) -> str:
    satirlar = []
    for i, d in enumerate(dersler, start=1):
        konu_metni = f" | Konular: {d.konular}" if d.konular.strip() else ""
        satirlar.append(
            f"{i}. {d.ad} — Sınav Tarihi: {d.sinav_tarihi} | Zorluk: {d.zorluk}/5{konu_metni}"
        )
    return "\n".join(satirlar)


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

    # Ana model + yedekler (tekrarları çıkararak sırayı koru)
    denenecek_modeller = list(dict.fromkeys([DEFAULT_MODEL, *YEDEK_MODELLER]))
    son_hata: Exception | None = None

    for model in denenecek_modeller:
        for deneme in range(2):  # her model için en fazla 2 deneme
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
                    time.sleep(1.5 * (deneme + 1))  # kısa bekleme: 1.5 sn, sonra 3 sn
                    continue
                if err.code == 404:
                    print(f"[Gemini] {model} bu anahtar için kullanılamıyor, sıradakine geçiliyor")
                    break
                raise  # 400/401/403 gibi kalıcı hatalar: tekrar denemenin anlamı yok

            except Exception as err:  # zaman aşımı / bağlantı kopması
                son_hata = err
                print(f"[Gemini] {model} yanıt vermedi ({type(err).__name__}), sıradakine geçiliyor")
                break

    raise RuntimeError(
        "Gemini sunucuları şu an çok yoğun, tüm modeller denendi. "
        "Lütfen 1-2 dakika sonra tekrar dene."
    ) from son_hata


def plan_olustur(istek: PlanOlusturIstegi) -> CalismaPlaniResponse:
    """Ders listesini Gemini'ye gönderir ve Pydantic şemasıyla doğrulanmış takvim döndürür."""
    baslangic = istek.baslangic_tarihi or date.today().isoformat()

    user_prompt = f"""
Bugünün / Başlangıç Tarihi: {baslangic}
Günlük Maksimum Çalışma Süresi: {istek.gunluk_saat} saat ({int(istek.gunluk_saat * 60)} dakika)

Dersler ve Sınav Tarihleri:
{_format_dersler(istek.dersler)}

Lütfen bu bilgilere göre bugünden başlayarak sınavlara kadar dengeli bir günlük çalışma planı oluştur.
""".strip()

    return _takvim_uret(user_prompt)


def plani_yeniden_dengele(istek: YenidenDengeleIstegi) -> CalismaPlaniResponse:
    """Kaçırılan/yetişmeyen konuları kalan günlere akıllıca yeniden dağıtır."""
    bugun = date.today().isoformat()
    eksikler = (
        "\n".join(f"- {k}" for k in istek.tamamlanmayan_konular)
        if istek.tamamlanmayan_konular
        else "- Belirtilen özel konu yok, genel telafi gerekli."
    )

    user_prompt = f"""
Bugünün Tarihi: {bugun}
Günlük Maksimum Çalışma Süresi: {istek.gunluk_saat} saat ({int(istek.gunluk_saat * 60)} dakika)

Mevcut Dersler ve Sınav Tarihleri:
{_format_dersler(istek.dersler)}

Öğrencinin Durumu / Notu: {istek.not_aciklama}
Yetişmeyen / Telafi Edilmesi Gereken Bloklar:
{eksikler}

Lütfen öğrencinin moralini bozmadan, panik yaratmadan ve günlük saat sınırını aşmadan
kalan günler için telafi odaklı YENİDEN DENGELENMİŞ bir çalışma planı üret.
""".strip()

    return _takvim_uret(user_prompt)
