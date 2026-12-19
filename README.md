# Sınav Takvimi Planlayıcı

Yapay zeka (Google Gemini) destekli, öğrencilerin sınav tarihlerine ve ders zorluklarına göre gün gün Pomodoro çalışma programı oluşturan, planları ve ilerlemeyi veritabanında kalıcı olarak saklayan ve yetişmeyen konuları akıllıca yeniden dengeleyen mikro-SaaS web uygulaması.

> SUBÜ Artek LLM Dönemlik Proje çalışması kapsamında geliştirilmektedir.

---

## Özellikler

- **Kullanıcı Girişi (Supabase Auth):** E-posta ve şifre ile kayıt olma / giriş yapma; her kullanıcı sadece kendi verilerine erişir (Row Level Security — RLS).
- **Dinamik Ders & Sınav Formu:** Plan başlığı, ders adı, sınav tarihi, 1–5 arası zorluk derecesi, opsiyonel alt konular ve günlük maksimum çalışma saati ayarı.
- **Yapılandırılmış Çıktı (Structured JSON):** Google Gemini API + Pydantic şema doğrulaması ile her gün için Pomodoro uyumlu bloklar (`ders`, `konu`, `sure_dk`, `odak`) ve günlük çalışma ipuçları.
- **Kalıcı Kayıtlar & Geçmiş Planlarım:** Oluşturulan her takvim (`calisma_planlari`) ve tekil çalışma bloğu (`gunluk_gorevler`) PostgreSQL veritabanında saklanır; atılan tikler anında kaydedilir ve eski planlar tekrar açılabilir veya silinebilir.
- **Akıllı Yeniden Dengeleme:** *"Yetişmedi — Yeniden Dengele"* butonu ile tamamlanmayan blokları kalan günlere günlük saat sınırını aşmadan yeniden dağıtır.
- **Atomik Kredi Sayacı:** Yeni üyelere başlangıçta otomatik 10 kredi tanımlanır. Backend her istekte JWT oturumunu doğrular; yalnızca plan başarıyla üretildiğinde 1 kredi düşer (hata durumunda kredi eksilmez).
- **Otomatik Yedek Model & Hata Yönetimi:** Yoğunluk (`503`) veya kota (`429`) durumlarında otomatik tekrar deneme ve yedek Gemini modellerine geçiş.

---

## Teknoloji Yığını

- **Frontend:** React 19, Vite, Tailwind CSS, Lucide Icons, `@supabase/supabase-js`
- **Backend:** Python 3.12, FastAPI, Pydantic, `google-genai`, `uv`
- **Veritabanı & Auth:** Supabase (PostgreSQL, Auth, Row Level Security)
- **LLM:** Google Gemini API (`gemini-3.5-flash-lite` + otomatik yedek modeller)

---

## Yerel Kurulum ve Çalıştırma

### 1. Veritabanı (Supabase)

1. Ücretsiz bir [Supabase](https://supabase.com) projesi oluşturun.
2. Panelden **SQL Editor → New query** ekranını açıp [`supabase/schema.sql`](supabase/schema.sql) dosyasının içeriğini yapıştırın ve **Run** butonuna basın. *(Tüm tablolar, RLS güvenlik kuralları, otomatik profil tetikleyicisi ve atomik kredi fonksiyonu tek seferde kurulur.)*

### 2. Backend (FastAPI)

```bash
cd backend
cp ayarlar.ornek.env ayarlar.env
# ayarlar.env içine GEMINI_API_KEY, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY
# ve SUPABASE_SECRET_KEY değerlerini yapıştır
uv sync
uv run uvicorn main:app --reload --port 8000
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
