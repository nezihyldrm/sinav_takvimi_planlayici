import { useEffect, useState } from 'react'
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  Circle,
  Clock,
  Lightbulb,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  AlertTriangle,
} from 'lucide-react'

const API_BASE = 'http://localhost:8000'

function getFutureDate(daysAhead) {
  const d = new Date()
  d.setDate(d.getDate() + daysAhead)
  return d.toISOString().split('T')[0]
}

function formatTurkishDate(isoDate) {
  try {
    const dateObj = new Date(`${isoDate}T00:00:00`)
    return new Intl.DateTimeFormat('tr-TR', {
      day: 'numeric',
      month: 'long',
      weekday: 'long',
    }).format(dateObj)
  } catch {
    return isoDate
  }
}

const ODAK_RENKLERI = {
  'Konu Anlatımı': 'bg-blue-50 text-blue-700 border-blue-200',
  'Soru Çözümü': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'Konu Tekrarı': 'bg-amber-50 text-amber-700 border-amber-200',
  'Çıkmış Soru / Deneme': 'bg-purple-50 text-purple-700 border-purple-200',
}

export default function App() {
  const [dersler, setDersler] = useState([
    {
      id: 1,
      ad: 'Algoritmalar',
      sinav_tarihi: getFutureDate(6),
      zorluk: 4,
      konular: 'Graf Teorisi, Dinamik Programlama',
    },
    {
      id: 2,
      ad: 'Veritabanı Sistemleri',
      sinav_tarihi: getFutureDate(9),
      zorluk: 3,
      konular: 'Normalizasyon, SQL Sorguları, İndeksleme',
    },
  ])
  const [gunlukSaat, setGunlukSaat] = useState(4)
  const [plan, setPlan] = useState(null)
  const [tamamlananlar, setTamamlananlar] = useState({})
  const [yukleniyor, setYukleniyor] = useState(false)
  const [dengeleniyor, setDengeleniyor] = useState(false)
  const [hata, setHata] = useState('')
  const [sunucuDurumu, setSunucuDurumu] = useState({ bagli: false, apiKeyHazir: false, model: '' })

  // Backend sağlık durumunu kontrol et
  useEffect(() => {
    fetch(`${API_BASE}/api/health`)
      .then((res) => res.json())
      .then((data) => {
        setSunucuDurumu({
          bagli: true,
          apiKeyHazir: Boolean(data.api_key_hazir),
          model: data.model || '',
        })
      })
      .catch(() => {
        setSunucuDurumu({ bagli: false, apiKeyHazir: false, model: '' })
      })
  }, [])

  const dersEkle = () => {
    setDersler((prev) => [
      ...prev,
      {
        id: Date.now(),
        ad: '',
        sinav_tarihi: getFutureDate(7),
        zorluk: 3,
        konular: '',
      },
    ])
  }

  const dersSil = (id) => {
    if (dersler.length <= 1) return
    setDersler((prev) => prev.filter((d) => d.id !== id))
  }

  const dersGuncelle = (id, alan, deger) => {
    setDersler((prev) =>
      prev.map((d) => (d.id === id ? { ...d, [alan]: deger } : d))
    )
  }

  const blokToggle = (blokKey) => {
    setTamamlananlar((prev) => ({ ...prev, [blokKey]: !prev[blokKey] }))
  }

  const handlePlanOlustur = async (e) => {
    e.preventDefault()
    setHata('')

    const gecerliDersler = dersler.filter((d) => d.ad.trim() && d.sinav_tarihi)
    if (gecerliDersler.length === 0) {
      setHata('Lütfen en az bir ders adı ve sınav tarihi gir.')
      return
    }

    setYukleniyor(true)
    try {
      const response = await fetch(`${API_BASE}/api/plan-olustur`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dersler: gecerliDersler.map(({ ad, sinav_tarihi, zorluk, konular }) => ({
            ad: ad.trim(),
            sinav_tarihi,
            zorluk: Number(zorluk),
            konular: konular.trim(),
          })),
          gunluk_saat: Number(gunlukSaat),
        }),
      })

      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.detail || 'Plan oluşturulurken bir hata oluştu.')
      }

      setPlan(data)
      setTamamlananlar({})
    } catch (err) {
      setHata(err.message || 'Sunucuya bağlanılamadı.')
    } finally {
      setYukleniyor(false)
    }
  }

  const handleYenidenDengele = async () => {
    if (!plan) return
    setHata('')
    setDengeleniyor(true)

    const eksikKonular = []
    plan.gunluk_plan.forEach((gun, gIdx) => {
      gun.calisma_bloklari.forEach((blok, bIdx) => {
        const key = `${gIdx}-${bIdx}`
        if (!tamamlananlar[key]) {
          eksikKonular.push(`${blok.ders}: ${blok.konu} (${blok.sure_dk} dk)`)
        }
      })
    })

    try {
      const response = await fetch(`${API_BASE}/api/yeniden-dengele`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dersler: dersler
            .filter((d) => d.ad.trim() && d.sinav_tarihi)
            .map(({ ad, sinav_tarihi, zorluk, konular }) => ({
              ad: ad.trim(),
              sinav_tarihi,
              zorluk: Number(zorluk),
              konular: konular.trim(),
            })),
          gunluk_saat: Number(gunlukSaat),
          tamamlanmayan_konular: eksikKonular.slice(0, 15),
          not_aciklama: 'Bugün planlanan bazı blokları yetiştiremedim, kalan günlere dengeli şekilde yeniden dağıt.',
        }),
      })

      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.detail || 'Yeniden dengeleme başarısız oldu.')
      }

      setPlan(data)
      setTamamlananlar({})
    } catch (err) {
      setHata(err.message || 'Sunucuya bağlanılamadı.')
    } finally {
      setDengeleniyor(false)
    }
  }

  // İlerleme hesaplama
  const toplamBlok = plan
    ? plan.gunluk_plan.reduce((acc, g) => acc + g.calisma_bloklari.length, 0)
    : 0
  const bitenBlok = Object.values(tamamlananlar).filter(Boolean).length
  const ilerlemeYuzdesi = toplamBlok > 0 ? Math.round((bitenBlok / toplamBlok) * 100) : 0

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Üst Menü */}
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <Calendar className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-900 sm:text-lg">
                Sınav Takvimi Planlayıcı
              </h1>
              <p className="text-xs text-slate-500">
                Gemini AI destekli Pomodoro çalışma programı
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-medium ${
                sunucuDurumu.bagli
                  ? sunucuDurumu.apiKeyHazir
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-amber-50 text-amber-700'
                  : 'bg-rose-50 text-rose-700'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  sunucuDurumu.bagli
                    ? sunucuDurumu.apiKeyHazir
                      ? 'bg-emerald-500'
                      : 'bg-amber-500'
                    : 'bg-rose-500'
                }`}
              />
              {!sunucuDurumu.bagli
                ? 'Backend Kapalı'
                : sunucuDurumu.apiKeyHazir
                  ? `Hazır (${sunucuDurumu.model})`
                  : 'API Anahtarı Bekleniyor'}
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:py-8">
        {/* API anahtarı uyarısı */}
        {sunucuDurumu.bagli && !sunucuDurumu.apiKeyHazir && (
          <div className="mb-6 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <p className="font-semibold">Son 1 adım: Gemini API Anahtarını Ekle</p>
              <p className="mt-0.5 text-amber-800">
                <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-xs">
                  backend/ayarlar.env
                </code>{' '}
                dosyasını açıp <code className="font-mono text-xs">GEMINI_API_KEY</code>{' '}
                kısmına Google AI Studio anahtarını yapıştır ve kaydet.
              </p>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* SOL PANEL: Ders Giriş Formu */}
          <section className="lg:col-span-5">
            <form
              onSubmit={handlePlanOlustur}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="mb-4 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                  <BookOpen className="h-4 w-4 text-indigo-600" />
                  Derslerim ve Sınavlarım
                </h2>
                <button
                  type="button"
                  onClick={dersEkle}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Ders Ekle
                </button>
              </div>

              <div className="space-y-3.5">
                {dersler.map((ders, index) => (
                  <div
                    key={ders.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
                  >
                    <div className="mb-2.5 flex items-center justify-between">
                      <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Ders #{index + 1}
                      </span>
                      {dersler.length > 1 && (
                        <button
                          type="button"
                          onClick={() => dersSil(ders.id)}
                          className="rounded p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                          title="Dersi sil"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-600">
                          Ders Adı
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="Örn: Veri Yapıları"
                          value={ders.ad}
                          onChange={(e) => dersGuncelle(ders.id, 'ad', e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-600">
                          Sınav Tarihi
                        </label>
                        <input
                          type="date"
                          required
                          value={ders.sinav_tarihi}
                          onChange={(e) =>
                            dersGuncelle(ders.id, 'sinav_tarihi', e.target.value)
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                        />
                      </div>
                    </div>

                    <div className="mt-2.5">
                      <label className="mb-1 block text-xs font-medium text-slate-600">
                        Zorluk Derecesi ({ders.zorluk}/5)
                      </label>
                      <div className="flex gap-1.5">
                        {[1, 2, 3, 4, 5].map((seviye) => (
                          <button
                            key={seviye}
                            type="button"
                            onClick={() => dersGuncelle(ders.id, 'zorluk', seviye)}
                            className={`flex-1 rounded-lg border py-1.5 text-xs font-semibold transition ${
                              ders.zorluk === seviye
                                ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            {seviye}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="mt-2.5">
                      <label className="mb-1 block text-xs font-medium text-slate-600">
                        Alt Konular <span className="text-slate-400">(opsiyonel)</span>
                      </label>
                      <input
                        type="text"
                        placeholder="Örn: Ağaçlar, Sıralama Algoritmaları"
                        value={ders.konular}
                        onChange={(e) => dersGuncelle(ders.id, 'konular', e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                      />
                    </div>
                  </div>
                ))}
              </div>

              {/* Günlük Çalışma Saati */}
              <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                    <Clock className="h-3.5 w-3.5 text-indigo-600" />
                    Günlük Maksimum Çalışma Süresi
                  </label>
                  <span className="rounded-md bg-indigo-100 px-2 py-0.5 text-xs font-bold text-indigo-700">
                    {gunlukSaat} saat / gün
                  </span>
                </div>
                <input
                  type="range"
                  min="1"
                  max="10"
                  step="0.5"
                  value={gunlukSaat}
                  onChange={(e) => setGunlukSaat(Number(e.target.value))}
                  className="w-full accent-indigo-600"
                />
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span>1 saat</span>
                  <span>5 saat</span>
                  <span>10 saat</span>
                </div>
              </div>

              {hata && (
                <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700">
                  {hata}
                </div>
              )}

              <button
                type="submit"
                disabled={yukleniyor}
                className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {yukleniyor ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Takvim Hazırlanıyor...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    Çalışma Takvimi Oluştur
                  </>
                )}
              </button>
            </form>
          </section>

          {/* SAĞ PANEL: Oluşturulan Takvim */}
          <section className="lg:col-span-7">
            {!plan ? (
              <div className="flex h-full min-h-[420px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
                <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
                  <Sparkles className="h-7 w-7" />
                </div>
                <h3 className="text-base font-semibold text-slate-800">
                  Kişisel Sınav Takvimin Burada Görünecek
                </h3>
                <p className="mt-1.5 max-w-sm text-sm text-slate-500">
                  Soldaki forma derslerini, sınav tarihlerini ve zorluk seviyelerini girip
                  butona bas. Gemini senin için gün gün Pomodoro blokları hazırlasın.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Özet ve İlerleme Kartı */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <span className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
                        {plan.toplam_kalan_gun} Günlük Plan
                      </span>
                      <h2 className="mt-1.5 text-lg font-bold text-slate-900">
                        Çalışma Stratejin
                      </h2>
                    </div>

                    <button
                      type="button"
                      onClick={handleYenidenDengele}
                      disabled={dengeleniyor}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 transition hover:bg-amber-100 disabled:opacity-60"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${dengeleniyor ? 'animate-spin' : ''}`}
                      />
                      {dengeleniyor ? 'Dengeleniyor...' : 'Yetişmedi — Yeniden Dengele'}
                    </button>
                  </div>

                  <p className="mt-2 text-sm leading-relaxed text-slate-600">
                    {plan.genel_strateji}
                  </p>

                  {/* İlerleme Çubuğu */}
                  <div className="mt-4">
                    <div className="mb-1 flex justify-between text-xs font-medium text-slate-600">
                      <span>Genel İlerleme</span>
                      <span>
                        {bitenBlok} / {toplamBlok} blok ({ilerlemeYuzdesi}%)
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-indigo-600 transition-all duration-300"
                        style={{ width: `${ilerlemeYuzdesi}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Gün Gün Kartlar */}
                {plan.gunluk_plan.map((gun, gIdx) => {
                  const gunlukToplamDk = gun.calisma_bloklari.reduce(
                    (sum, b) => sum + b.sure_dk,
                    0
                  )
                  return (
                    <div
                      key={`${gun.tarih}-${gIdx}`}
                      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                    >
                      <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-3">
                        <div className="flex items-center gap-2">
                          <Calendar className="h-4 w-4 text-indigo-600" />
                          <h3 className="font-semibold text-slate-900">
                            {formatTurkishDate(gun.tarih)}
                          </h3>
                        </div>
                        <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">
                          Toplam {gunlukToplamDk} dk
                        </span>
                      </div>

                      <div className="space-y-2.5">
                        {gun.calisma_bloklari.map((blok, bIdx) => {
                          const key = `${gIdx}-${bIdx}`
                          const bitti = Boolean(tamamlananlar[key])
                          const renk =
                            ODAK_RENKLERI[blok.odak] ||
                            'bg-slate-50 text-slate-700 border-slate-200'

                          return (
                            <div
                              key={key}
                              onClick={() => blokToggle(key)}
                              className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${
                                bitti
                                  ? 'border-emerald-200 bg-emerald-50/40 opacity-75'
                                  : 'border-slate-200 bg-white hover:border-indigo-200 hover:bg-indigo-50/20'
                              }`}
                            >
                              <div className="mt-0.5 text-indigo-600">
                                {bitti ? (
                                  <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                                ) : (
                                  <Circle className="h-5 w-5 text-slate-300" />
                                )}
                              </div>

                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span
                                    className={`text-sm font-semibold ${
                                      bitti ? 'text-slate-500 line-through' : 'text-slate-900'
                                    }`}
                                  >
                                    {blok.ders}
                                  </span>
                                  <span
                                    className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${renk}`}
                                  >
                                    {blok.odak}
                                  </span>
                                </div>
                                <p
                                  className={`mt-0.5 text-sm ${
                                    bitti ? 'text-slate-400 line-through' : 'text-slate-600'
                                  }`}
                                >
                                  {blok.konu}
                                </p>
                              </div>

                              <div className="shrink-0 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700">
                                {blok.sure_dk} dk
                              </div>
                            </div>
                          )
                        })}
                      </div>

                      {gun.gunun_ipucu && (
                        <div className="mt-3.5 flex items-start gap-2 rounded-xl bg-indigo-50/70 px-3.5 py-2.5 text-xs text-indigo-900">
                          <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
                          <span>{gun.gunun_ipucu}</span>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  )
}
