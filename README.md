# Sınav Takvimi Planlayıcı

Yapay zeka (Google Gemini) destekli, öğrencilerin sınav tarihlerine ve ders zorluklarına göre gün gün Pomodoro çalışma programı oluşturan ve yetişmeyen konuları akıllıca yeniden dengeleyen mikro-SaaS web uygulaması.

> SUBÜ Artek LLM Dönemlik Proje çalışması kapsamında geliştirilmektedir.

---

## Mevcut Özellikler (Aşama 1 & 2 — MVP)

- **Dinamik Ders & Sınav Formu:** Ders adı, sınav tarihi, 1–5 arası zorluk derecesi, opsiyonel alt konular ve günlük maksimum çalışma saati ayarı.
- **Yapılandırılmış Çıktı (Structured JSON):** Google Gemini API + Pydantic şema doğrulaması ile her gün için Pomodoro uyumlu bloklar (`ders`, `konu`, `sure_dk`, `odak`) ve günlük çalışma ipuçları.
- **İlerleme Takibi:** Tamamlanan çalışma bloklarına tik atma ve canlı ilerleme çubuğu.
- **Akıllı Yeniden Dengeleme:** *"Yetişmedi — Yeniden Dengele"* butonu ile tamamlanmayan blokları kalan günlere günlük saat sınırını aşmadan yeniden dağıtma.
- **Otomatik Yedek Model & Hata Yönetimi:** Yoğunluk (503) veya kota (429) durumlarında otomatik tekrar deneme ve yedek Gemini modellerine geçiş.

---

## Teknoloji Yığını

- **Frontend:** React 19, Vite, Tailwind CSS, Lucide Icons
- **Backend:** Python 3.12, FastAPI, Pydantic, `google-genai`, `uv`
- **LLM:** Google Gemini API (`gemini-3.5-flash-lite` + otomatik yedek modeller)

---

## Yerel Kurulum ve Çalıştırma

### 1. Backend (FastAPI)

```bash
cd backend
cp ayarlar.ornek.env ayarlar.env
# ayarlar.env içine Google AI Studio'dan aldığın GEMINI_API_KEY değerini yapıştır
uv sync
uv run uvicorn main:app --reload --port 8000
```

### 2. Frontend (React + Vite)

```bash
cd frontend
npm install
npm run dev -- --port 5173
```

Uygulama `http://localhost:5173` adresinde, API dokümantasyonu ise `http://127.0.0.1:8000/docs` adresinde açılır.

---

## Yol Haritası

- [x] **Aşama 1:** Dinamik ders formu ve FastAPI + Gemini bağlantısı
- [x] **Aşama 2:** Yapılandırılmış JSON takvim çıktısı, Pomodoro blokları ve yeniden dengeleme
- [ ] **Aşama 3:** Supabase Auth (kullanıcı girişi), veritabanı kayıtları ve kredi sayacı
- [ ] **Aşama 4:** Uç senaryo testleri ve canlıya alma (deploy)
- [ ] **Bonus:** Google Calendar uyumlu `.ics` takvim dosyası dışa aktarma
