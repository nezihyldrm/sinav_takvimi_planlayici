import { useEffect, useRef, useState } from 'react'
import {
  BookOpen,
  Calendar,
  CalendarPlus,
  CheckCircle2,
  Circle,
  Clock,
  Coins,
  FolderClock,
  Lightbulb,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  AlertTriangle,
} from 'lucide-react'
import { supabase } from './supabaseClient'
import {
  gorevDurumGuncelle,
  planDetayGetir,
  planiSil,
  planlariListele,
} from './planService'
import AuthScreen from './components/AuthScreen'
import TakvimIndirModal from './components/TakvimIndirModal'

const API_BASE =
  import.meta.env.VITE_API_BASE ?? (import.meta.env.DEV ? 'http://localhost:8000' : '')

async function guvenliJsonOku(response) {
  const metin = await response.text()
  if (!metin) return {}
  try {
    return JSON.parse(metin)
  } catch {
    return {
      detail: 'Sunucu geçici olarak geçersiz yanıt döndürdü. Lütfen biraz sonra tekrar dene.',
    }
  }
}

function getFutureDate(daysAhead) {
  const d = new Date()
  d.setDate(d.getDate() + daysAhead)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function turkceKucuk(metin) {
  return (metin || '').replaceAll('İ', 'i').replaceAll('I', 'ı').toLowerCase().trim()
}

function dersListesiniDogrula(gecerliDersler, bugunIso) {
  if (gecerliDersler.length === 0) {
    return 'Lütfen en az bir ders adı ve sınav tarihi gir.'
  }

  const maksIso = getFutureDate(365)
  const gorulenler = new Set()

  for (const d of gecerliDersler) {
    if (!/[a-zA-Z0-9ğüşıöçĞÜŞİÖÇ]/.test(d.ad)) {
      return 'Ders adı yalnızca özel karakterlerden oluşamaz.'
    }
    const anahtar = turkceKucuk(d.ad)
    if (gorulenler.has(anahtar)) {
      return `'${d.ad}' dersi birden fazla kez eklenmiş. Aynı dersi tek kartta toplayabilirsin.`
    }
    gorulenler.add(anahtar)

    if (d.sinav_tarihi < bugunIso) {
      return `'${d.ad}' dersinin sınav tarihi (${d.sinav_tarihi}) geçmişte kalmış. Lütfen güncel bir tarih seç.`
    }
    if (d.sinav_tarihi > maksIso) {
      return `'${d.ad}' dersinin sınav tarihi 1 yıldan daha uzak olamaz.`
    }
  }
  return null
}

function planDegisiklikKontrolu({ plan, aktifDersler, gunlukSaat, tamamlananSayisi, bugunIso }) {
  // 1. En az bir görev tamamlandıysa kalanlar yeniden dengelenebilir
  if (tamamlananSayisi > 0) return true

  // 2. Plandaki ilk çalışma gününün tarihi geçtiyse (kaçırılan gün varsa) dengelenebilir
  const ilkGunTarihi = plan?.gunluk_plan?.[0]?.tarih
  if (ilkGunTarihi && ilkGunTarihi < bugunIso) return true

  // 3. Günlük çalışma saati değiştiyse dengelenebilir
  if (Number(plan?.gunluk_saat) !== Number(gunlukSaat)) return true

  // 4. Ders listesi (ad, tarih, zorluk veya konular) değiştiyse dengelenebilir
  const kayitliDersler = plan?.dersler || []
  if (kayitliDersler.length !== aktifDersler.length) return true

  for (let i = 0; i < aktifDersler.length; i += 1) {
    const k = kayitliDersler[i] || {}
    const a = aktifDersler[i]
    if (
      turkceKucuk(k.ad) !== turkceKucuk(a.ad) ||
      (k.sinav_tarihi || '') !== a.sinav_tarihi ||
      Number(k.zorluk) !== Number(a.zorluk) ||
      (k.konular || '').trim() !== a.konular
    ) {
      return true
    }
  }

  return false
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

function formatShortDateTime(isoTimestamp) {
  try {
    return new Intl.DateTimeFormat('tr-TR', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(isoTimestamp))
  } catch {
    return ''
  }
}

const ODAK_RENKLERI = {
  'Konu Anlatımı': 'bg-blue-50 text-blue-700 border-blue-200',
  'Soru Çözümü': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'Konu Tekrarı': 'bg-amber-50 text-amber-700 border-amber-200',
  'Çıkmış Soru / Deneme': 'bg-purple-50 text-purple-700 border-purple-200',
}

export default function App() {
  // Supabase oturum ve kullanıcı kredisi durumu
  const [session, setSession] = useState(null)
  const [oturumKontrolEdiliyor, setOturumKontrolEdiliyor] = useState(true)
  const [kredi, setKredi] = useState(null)

  // Form durumları
  const [planBasligi, setPlanBasligi] = useState('')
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

  // Aktif plan ve geçmiş planlar
  const [plan, setPlan] = useState(null)
  const [gecmisPlanlar, setGecmisPlanlar] = useState([])
  const [planAciliyor, setPlanAciliyor] = useState(false)

  // Yükleme ve hata durumları
  const [yukleniyor, setYukleniyor] = useState(false)
  const [dengeleniyor, setDengeleniyor] = useState(false)
  const [icsModalAcik, setIcsModalAcik] = useState(false)
  const [krediBilgiAcik, setKrediBilgiAcik] = useState(false)
  const [hata, setHata] = useState('')
  const [dengelemeUyarisi, setDengelemeUyarisi] = useState('')
  const [sunucuDurumu, setSunucuDurumu] = useState({
    bagli: false,
    apiKeyHazir: false,
    supabaseSecretHazir: false,
    model: '',
  })

  const takvimRef = useRef(null)

  // Supabase oturum durumunu dinle
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setOturumKontrolEdiliyor(false)
    })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      if (!nextSession) {
        setKredi(null)
        setPlan(null)
        setGecmisPlanlar([])
      }
    })

    return () => subscription.unsubscribe()
  }, [])

  // Giriş yapan kullanıcının kredisini ve geçmiş planlarını veritabanından yükle
  useEffect(() => {
    const userId = session?.user?.id
    if (!userId) return

    let iptal = false

    async function kullaniciVerileriniYukle() {
      try {
        const [{ data: profil }, liste] = await Promise.all([
          supabase.from('profiller').select('kredi').eq('id', userId).single(),
          planlariListele(userId),
        ])

        if (iptal) return
        if (profil) setKredi(profil.kredi)
        setGecmisPlanlar(liste)

        // Kullanıcının kayıtlı son planı varsa otomatik aç
        if (liste.length > 0) {
          const sonPlan = await planDetayGetir(liste[0].id)
          if (!iptal) setPlan(sonPlan)
        }
      } catch (err) {
        console.error('Kullanıcı verileri yüklenemedi:', err)
      }
    }

    kullaniciVerileriniYukle()
    return () => {
      iptal = true
    }
  }, [session?.user?.id])

  // Backend sağlık durumunu kontrol et
  useEffect(() => {
    fetch(`${API_BASE}/api/health`)
      .then((res) => res.json())
      .then((data) => {
        setSunucuDurumu({
          bagli: true,
          apiKeyHazir: Boolean(data.api_key_hazir),
          supabaseSecretHazir: Boolean(data.supabase_secret_hazir),
          model: data.model || '',
        })
      })
      .catch(() => {
        setSunucuDurumu({
          bagli: false,
          apiKeyHazir: false,
          supabaseSecretHazir: false,
          model: '',
        })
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
    setDengelemeUyarisi('')
    setDersler((prev) =>
      prev.map((d) => (d.id === id ? { ...d, [alan]: deger } : d))
    )
  }

  const gecmisListeyiYenile = async () => {
    if (!session?.user?.id) return
    const liste = await planlariListele(session.user.id)
    setGecmisPlanlar(liste)
  }

  const handlePlanSec = async (planId) => {
    if (plan?.id === planId) return
    setHata('')
    setPlanAciliyor(true)
    try {
      const detay = await planDetayGetir(planId)
      setPlan(detay)
      if (detay.dersler?.length > 0) {
        setDersler(
          detay.dersler.map((d, i) => ({
            id: Date.now() + i,
            ad: d.ad || '',
            sinav_tarihi: d.sinav_tarihi || getFutureDate(7),
            zorluk: Number(d.zorluk) || 3,
            konular: d.konular || '',
          }))
        )
      }
      if (detay.gunluk_saat) {
        setGunlukSaat(detay.gunluk_saat)
      }
    } catch (err) {
      setHata('Plan yüklenirken bir hata oluştu: ' + err.message)
    } finally {
      setPlanAciliyor(false)
    }
  }

  const handlePlanSil = async (e, planId) => {
    e.stopPropagation()
    try {
      await planiSil(planId)
      const yeniListe = gecmisPlanlar.filter((p) => p.id !== planId)
      setGecmisPlanlar(yeniListe)

      if (plan?.id === planId) {
        if (yeniListe.length > 0) {
          const sonraki = await planDetayGetir(yeniListe[0].id)
          setPlan(sonraki)
        } else {
          setPlan(null)
        }
      }
    } catch (err) {
      setHata('Plan silinemedi: ' + err.message)
    }
  }

  // Tik atıldığında anında arayüzü güncelle ve Supabase'e kaydet
  const blokToggle = async (gorevId, mevcutDurum) => {
    setDengelemeUyarisi('')
    const yeniDurum = !mevcutDurum

    const durumUygula = (hedefDurum) => {
      setPlan((prev) => {
        if (!prev) return prev
        return {
          ...prev,
          gunluk_plan: prev.gunluk_plan.map((gun) => ({
            ...gun,
            calisma_bloklari: gun.calisma_bloklari.map((b) =>
              b.id === gorevId ? { ...b, tamamlandi: hedefDurum } : b
            ),
          })),
        }
      })
    }

    durumUygula(yeniDurum)

    try {
      await gorevDurumGuncelle(gorevId, yeniDurum)
    } catch (err) {
      // Veritabanı hatası olursa eski haline geri al
      durumUygula(mevcutDurum)
      setHata('Görev durumu kaydedilemedi: ' + err.message)
    }
  }

  const handlePlanOlustur = async (e) => {
    e.preventDefault()
    setHata('')

    const gecerliDersler = dersler
      .filter((d) => d.ad.trim() && d.sinav_tarihi)
      .map(({ ad, sinav_tarihi, zorluk, konular }) => ({
        ad: ad.trim(),
        sinav_tarihi,
        zorluk: Number(zorluk),
        konular: konular.trim(),
      }))

    const bugunIso = getFutureDate(0)
    const dogrulamaHatasi = dersListesiniDogrula(gecerliDersler, bugunIso)
    if (dogrulamaHatasi) {
      setHata(dogrulamaHatasi)
      return
    }

    setYukleniyor(true)
    try {
      const {
        data: { session: guncelOturum },
      } = await supabase.auth.getSession()
      if (!guncelOturum?.access_token) {
        throw new Error('Oturum süresi dolmuş. Lütfen tekrar giriş yap.')
      }

      const response = await fetch(`${API_BASE}/api/plan-olustur`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${guncelOturum.access_token}`,
        },
        body: JSON.stringify({
          baslik: planBasligi.trim(),
          dersler: gecerliDersler,
          gunluk_saat: Number(gunlukSaat),
        }),
      })

      const data = await guvenliJsonOku(response)
      if (!response.ok) {
        throw new Error(data.detail || 'Plan oluşturulurken bir hata oluştu.')
      }

      if (typeof data.kalan_kredi === 'number') {
        setKredi(data.kalan_kredi)
      }

      // Yanıt doğrudan veritabanı görev ID'lerini içerir; ikinci bir okuma isteğine gerek yoktur
      setPlan(data)
      setPlanBasligi('')
      setGecmisPlanlar((prev) => [
        {
          id: data.id,
          baslik: data.baslik,
          toplam_kalan_gun: data.toplam_kalan_gun,
          gunluk_saat: data.gunluk_saat,
          created_at: data.created_at || new Date().toISOString(),
        },
        ...prev.filter((p) => p.id !== data.id),
      ])
      gecmisListeyiYenile().catch(() => {})
      takvimRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    } catch (err) {
      setHata(err.message || 'Sunucuya bağlanılamadı.')
    } finally {
      setYukleniyor(false)
    }
  }

  const handleYenidenDengele = async () => {
    if (!plan) return
    setHata('')
    setDengelemeUyarisi('')

    const eksikKonular = []
    let tamamlananSayisi = 0
    plan.gunluk_plan.forEach((gun) => {
      gun.calisma_bloklari.forEach((blok) => {
        if (!blok.tamamlandi) {
          eksikKonular.push(`${blok.ders}: ${blok.konu} (${blok.sure_dk} dk)`)
        } else {
          tamamlananSayisi += 1
        }
      })
    })

    if (eksikKonular.length === 0) {
      setDengelemeUyarisi(
        'Harika! Bu plandaki tüm çalışma bloklarını zaten tamamladın; yeniden dengelenecek eksik konu kalmadı.'
      )
      return
    }

    const bugunIso = getFutureDate(0)
    const gecerliDersler = dersler
      .filter((d) => d.ad.trim() && d.sinav_tarihi)
      .map(({ ad, sinav_tarihi, zorluk, konular }) => ({
        ad: ad.trim(),
        sinav_tarihi,
        zorluk: Number(zorluk),
        konular: konular.trim(),
      }))

    const aktifDersler = gecerliDersler.filter((d) => d.sinav_tarihi >= bugunIso)
    if (aktifDersler.length === 0) {
      setDengelemeUyarisi(
        'Bu plandaki tüm sınavların tarihi geçmiş; yeniden dengelenecek aktif sınav kalmamış.'
      )
      return
    }

    const dogrulamaHatasi = dersListesiniDogrula(aktifDersler, bugunIso)
    if (dogrulamaHatasi) {
      setDengelemeUyarisi(dogrulamaHatasi)
      return
    }

    const degisiklikVar = planDegisiklikKontrolu({
      plan,
      aktifDersler,
      gunlukSaat,
      tamamlananSayisi,
      bugunIso,
    })

    if (!degisiklikVar) {
      setDengelemeUyarisi('Takvimde henüz hiçbir değişiklik yok.')
      return
    }

    setDengeleniyor(true)

    try {
      const {
        data: { session: guncelOturum },
      } = await supabase.auth.getSession()
      if (!guncelOturum?.access_token) {
        throw new Error('Oturum süresi dolmuş. Lütfen tekrar giriş yap.')
      }

      const kokBaslik = (plan.baslik || 'Sınav Çalışma Planı')
        .replace(/ \(Dengelenmiş\)$/, '')
        .slice(0, 105)
        .trim()

      const response = await fetch(`${API_BASE}/api/yeniden-dengele`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${guncelOturum.access_token}`,
        },
        body: JSON.stringify({
          baslik: `${kokBaslik} (Dengelenmiş)`,
          dersler: aktifDersler,
          gunluk_saat: Number(gunlukSaat),
          tamamlanmayan_konular: eksikKonular.slice(0, 15),
          not_aciklama:
            'Bugün planlanan bazı blokları yetiştiremedim, kalan günlere dengeli şekilde yeniden dağıt.',
        }),
      })

      const data = await guvenliJsonOku(response)
      if (!response.ok) {
        throw new Error(data.detail || 'Yeniden dengeleme başarısız oldu.')
      }

      if (typeof data.kalan_kredi === 'number') {
        setKredi(data.kalan_kredi)
      }

      // Yanıt doğrudan kaydedilmiş görev ID'lerini içerir; ikinci istek hatası riski sıfırdır
      setPlan(data)
      setGecmisPlanlar((prev) => [
        {
          id: data.id,
          baslik: data.baslik,
          toplam_kalan_gun: data.toplam_kalan_gun,
          gunluk_saat: data.gunluk_saat,
          created_at: data.created_at || new Date().toISOString(),
        },
        ...prev.filter((p) => p.id !== data.id),
      ])
      gecmisListeyiYenile().catch(() => {})
      takvimRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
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
  const bitenBlok = plan
    ? plan.gunluk_plan.reduce(
        (acc, g) => acc + g.calisma_bloklari.filter((b) => b.tamamlandi).length,
        0
      )
    : 0
  const ilerlemeYuzdesi = toplamBlok > 0 ? Math.round((bitenBlok / toplamBlok) * 100) : 0

  if (oturumKontrolEdiliyor) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="flex items-center gap-2.5 text-sm font-medium text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
          Oturum kontrol ediliyor...
        </div>
      </div>
    )
  }

  if (!session) {
    return <AuthScreen />
  }

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Üst Menü */}
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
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

          <div className="flex flex-wrap items-center gap-2 text-xs">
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

            {/* Kalan Kredi Rozeti ve Anında Açılan Bilgi Balonu */}
            <div
              className="relative"
              onMouseEnter={() => setKrediBilgiAcik(true)}
              onMouseLeave={() => setKrediBilgiAcik(false)}
            >
              <button
                type="button"
                onClick={() => setKrediBilgiAcik((v) => !v)}
                onBlur={() => setKrediBilgiAcik(false)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 font-semibold text-indigo-700 transition hover:bg-indigo-100"
              >
                <Coins className="h-3.5 w-3.5" />
                {kredi !== null ? `${kredi} Kredi` : '...'}
              </button>

              {krediBilgiAcik && (
                <div className="absolute top-full right-0 z-30 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-3 text-left text-xs shadow-lg">
                  <p className="font-semibold text-slate-900">Haftalık Ücretsiz Kredi</p>
                  <p className="mt-1 leading-relaxed text-slate-600">
                    Her yeni plan ve yeniden dengeleme 1 kredi kullanır. Kredin her{' '}
                    <strong className="text-indigo-700">Pazartesi 00:00&apos;da</strong> otomatik
                    olarak <strong>10&apos;a</strong> tamamlanır.
                  </p>
                </div>
              )}
            </div>

            {/* Kullanıcı E-posta ve Çıkış */}
            <span className="hidden text-slate-500 md:inline">{session.user.email}</span>
            <button
              type="button"
              onClick={() => supabase.auth.signOut()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
              title="Çıkış Yap"
            >
              <LogOut className="h-3.5 w-3.5" />
              Çıkış
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:py-8">
        {/* Supabase Secret Key uyarısı */}
        {sunucuDurumu.bagli && sunucuDurumu.apiKeyHazir && !sunucuDurumu.supabaseSecretHazir && (
          <div className="mb-6 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <p className="font-semibold">Kredi Sayacı İçin Son 1 Adım: Supabase Secret Key</p>
              <p className="mt-0.5 text-amber-800">
                Supabase Panel → <strong>Settings → API Keys</strong> sayfasından{' '}
                <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-xs">
                  Secret key
                </code>{' '}
                değerini kopyalayıp{' '}
                <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-xs">
                  backend/ayarlar.env
                </code>{' '}
                içindeki <code className="font-mono text-xs">SUPABASE_SECRET_KEY=</code> satırına
                yapıştır ve kaydet.
              </p>
            </div>
          </div>
        )}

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
          {/* SOL PANEL: Ders Formu + Geçmiş Planlarım */}
          <section className="space-y-5 lg:col-span-5">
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

              {/* Plan Başlığı */}
              <div className="mb-4">
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Plan Başlığı <span className="text-slate-400">(opsiyonel)</span>
                </label>
                <input
                  type="text"
                  maxLength={100}
                  placeholder="Örn: 2026 Güz Finalleri"
                  value={planBasligi}
                  onChange={(e) => setPlanBasligi(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                />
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
                          min={getFutureDate(0)}
                          max={getFutureDate(365)}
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
                  onChange={(e) => {
                    setDengelemeUyarisi('')
                    setGunlukSaat(Number(e.target.value))
                  }}
                  className="w-full accent-indigo-600"
                />
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span>1 saat</span>
                  <span>5 saat</span>
                  <span>10 saat</span>
                </div>
              </div>

              {dersler.some((d) => d.sinav_tarihi > getFutureDate(14)) && (
                <div className="mt-4 rounded-xl border border-indigo-100 bg-indigo-50/70 p-3 text-xs text-indigo-800">
                  Sınavlarına 14 günden fazla süre olduğu için en kritik ve öncelikli{' '}
                  <strong>ilk 14 gün</strong> detaylı olarak planlanacaktır.
                </div>
              )}

              {hata && (
                <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700">
                  {hata}
                </div>
              )}

              <button
                type="submit"
                disabled={yukleniyor || kredi === 0}
                className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {yukleniyor ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Takvim Hazırlanıyor ve Kaydediliyor...
                  </>
                ) : kredi === 0 ? (
                  "Haftalık Kredin Tükendi (Pazartesi 00:00'da Yenilenir)"
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    Çalışma Takvimi Oluştur (1 Kredi)
                  </>
                )}
              </button>
            </form>

            {/* GEÇMİŞ PLANLARIM */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
                <FolderClock className="h-4 w-4 text-indigo-600" />
                Geçmiş Planlarım ({gecmisPlanlar.length})
              </h2>

              {gecmisPlanlar.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Henüz kayıtlı planın yok. İlk takvimini oluşturduğunda burada otomatik
                  saklanacak.
                </p>
              ) : (
                <div className="space-y-2">
                  {gecmisPlanlar.map((p) => {
                    const secili = plan?.id === p.id
                    return (
                      <div
                        key={p.id}
                        onClick={() => handlePlanSec(p.id)}
                        className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2.5 transition ${
                          secili
                            ? 'border-indigo-300 bg-indigo-50/70'
                            : 'border-slate-200 bg-slate-50/50 hover:border-indigo-200 hover:bg-white'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-900">
                            {p.baslik}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {p.toplam_kalan_gun} gün · {p.gunluk_saat} sa/gün ·{' '}
                            {formatShortDateTime(p.created_at)}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => handlePlanSil(e, p.id)}
                          className="shrink-0 rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                          title="Planı sil"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </section>

          {/* SAĞ PANEL: Oluşturulan / Seçilen Takvim */}
          <section ref={takvimRef} className="scroll-mt-20 lg:col-span-7">
            {planAciliyor ? (
              <div className="flex h-full min-h-[420px] items-center justify-center rounded-2xl border border-slate-200 bg-white">
                <div className="flex items-center gap-2 text-sm text-slate-500">
                  <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
                  Plan yükleniyor...
                </div>
              </div>
            ) : !plan ? (
              <div className="flex h-full min-h-[420px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
                <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
                  <Sparkles className="h-7 w-7" />
                </div>
                <h3 className="text-base font-semibold text-slate-800">
                  Kişisel Sınav Takvimin Burada Görünecek
                </h3>
                <p className="mt-1.5 max-w-sm text-sm text-slate-500">
                  Soldaki forma derslerini, sınav tarihlerini ve zorluk seviyelerini girip
                  butona bas. Gemini senin için gün gün Pomodoro blokları hazırlayıp
                  veritabanına kaydetsin.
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
                        {plan.baslik || 'Çalışma Stratejin'}
                      </h2>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setIcsModalAcik(true)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
                      >
                        <CalendarPlus className="h-3.5 w-3.5" />
                        Takvime Aktar (.ics)
                      </button>

                      <button
                        type="button"
                        onClick={handleYenidenDengele}
                        disabled={dengeleniyor || kredi === 0}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 transition hover:bg-amber-100 disabled:opacity-60"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${dengeleniyor ? 'animate-spin' : ''}`}
                        />
                        {dengeleniyor
                          ? 'Dengeleniyor...'
                          : 'Yetişmedi — Yeniden Dengele (1 Kredi)'}
                      </button>
                    </div>
                  </div>

                  <p className="mt-2 text-sm leading-relaxed text-slate-600">
                    {plan.genel_strateji}
                  </p>

                  {dengelemeUyarisi && (
                    <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900">
                      {dengelemeUyarisi}
                    </div>
                  )}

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
                        {gun.calisma_bloklari.map((blok) => {
                          const bitti = Boolean(blok.tamamlandi)
                          const renk =
                            ODAK_RENKLERI[blok.odak] ||
                            'bg-slate-50 text-slate-700 border-slate-200'

                          return (
                            <div
                              key={blok.id}
                              onClick={() => blokToggle(blok.id, bitti)}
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

      <TakvimIndirModal
        plan={plan}
        acik={icsModalAcik}
        onKapat={() => setIcsModalAcik(false)}
      />
    </div>
  )
}
