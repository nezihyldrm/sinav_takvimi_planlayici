# Sınav Takvimi Planlayıcı

Yapay zeka (Google Gemini) destekli, öğrencilerin sınav tarihlerine ve ders zorluklarına göre gün gün Pomodoro çalışma programı oluşturan, planları ve ilerlemeyi veritabanında kalıcı olarak saklayan, takvim uygulamalarına (`.ics`) aktaran ve yetişmeyen konuları akıllıca yeniden dengeleyen mikro-SaaS web uygulaması.

> SUBÜ Artek LLM Dönemlik Proje çalışması kapsamında geliştirilmektedir.

---

## Özellikler

- **Kullanıcı Girişi (Supabase Auth & RLS):** E-posta ve şifre ile kayıt olma / giriş yapma; Satır Bazlı Güvenlik (RLS) ile her kullanıcı yalnızca kendi verilerine erişir.
- **Dinamik Ders & Girdi Korumaları:** Plan başlığı, ders adı, sınav tarihi (geçmiş tarih ve mükerrer ders korumalı), 1–5 arası zorluk derecesi, opsiyonel alt konular ve günlük maksimum çalışma saati ayarı.
- **Yapılandırılmış Çıktı & Deterministik Son Kontrol:** Google Gemini API + Pydantic şema doğrulaması ve Python son-kontrol katmanı ile 90 dk blok sınırı, sınav günü 30 dk hafif tekrar kuralı ve sınavı biten dersin sonraki günlere taşmaması garanti altına alınır.
- **Kalıcı Kayıtlar & Geçmiş Planlarım:** Oluşturulan her takvim (`calisma_planlari`) ve tekil çalışma bloğu (`gunluk_gorevler`) PostgreSQL veritabanında saklanır; atılan tikler anında kaydedilir ve eski planlar tekrar açılabilir veya silinebilir.
- **Pomodoro Ritimli Takvime Aktarma (`.ics`):** Seçilebilir günlük başlangıç saati, kısa mola, ~90 dk birikim sonrası otomatik uzun mola ve 15 dk öncesi bildirim alarmıyla Google Calendar, Apple Takvim ve Outlook uyumlu RFC 5545 `.ics` dosyası üretir.
- **Akıllı Yeniden Dengeleme:** *"Yetişmedi — Yeniden Dengele"* butonu ile tamamlanmayan blokları kalan günlere günlük saat sınırını aşmadan yeniden dağıtır; planda hiçbir değişiklik yoksa gereksiz kredi tüketimini engeller.
- **Atomik Plan Kaydı & Haftalık Kredi Sayacı:** Yeni üyelere 10 kredi tanımlanır ve `pg_cron` ile her Pazartesi 00:00'da (TR) otomatik 10'a tamamlanır. Plan kaydı ve 1 kredi düşümü tek bir atomik PostgreSQL ACID işleminde (`plani_kaydet_ve_kredi_dus`) gerçekleşir.
- **Otomatik Yedek Model & Hata Yönetimi:** Yoğunluk (`503`) veya kota (`429`) durumlarında otomatik tekrar deneme, yedek Gemini modellerine geçiş ve güvenli sunucu hata loglaması.

---

## Teknoloji Yığını

- **Frontend:** React 19, Vite, Tailwind CSS, Lucide Icons, `@supabase/supabase-js`
- **Backend:** Python 3.12, FastAPI, Pydantic, `google-genai`, `uv`
- **Veritabanı & Zamanlayıcı:** Supabase (PostgreSQL, Auth, Row Level Security, `pg_cron`)
- **LLM:** Google Gemini API (`gemini-3.5-flash-lite` + otomatik yedek modeller)

---

## Yerel Kurulum ve Çalıştırma

### 1. Veritabanı (Supabase)

1. Ücretsiz bir [Supabase](https://supabase.com) projesi oluşturun.
2. Panelden **SQL Editor → New query** ekranını açıp [`supabase/schema.sql`](supabase/schema.sql) dosyasının içeriğini yapıştırın ve **Run** butonuna basın. *(Tablolar, RLS güvenlik kuralları, otomatik profil tetikleyicisi, atomik kayıt/kredi fonksiyonu ve haftalık `pg_cron` yenileme görevi tek seferde kurulur.)*

### 2. Backend (FastAPI)

```bash
cd backend
cp ayarlar.ornek.env ayarlar.env
# ayarlar.env içine GEMINI_API_KEY, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY
# ve SUPABASE_SECRET_KEY değerlerini yapıştır
uv sync
uv run uvicorn main:app --reload --port 8000
```

Yerel doğrulama testlerini çalıştırmak için:

```bash
cd backend
uv run python test_senaryolari.py          # İnternetsiz yerel birim ve mock testleri
uv run python test_senaryolari.py --live   # Canlı Gemini API stres ve dengeleme testi
```

### 3. Frontend (React + Vite)

```bash
cd frontend
cp .env.example .env
# .env içine VITE_SUPABASE_URL ve VITE_SUPABASE_PUBLISHABLE_KEY değerlerini yapıştır
npm install
npm run dev -- --port 5173
```

Uygulama `http://localhost:5173` adresinde, API dokümantasyonu ise `http://127.0.0.1:8000/docs` adresinde açılır.
