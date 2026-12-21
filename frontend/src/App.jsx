import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Calendar,
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Flame,
  History,
  LayoutGrid,
  Lightbulb,
  List,
  Loader2,
  LogOut,
  Moon,
  Palette,
  Play,
  Plus,
  RefreshCw,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Timer,
  Trash2,
  Zap,
} from 'lucide-react'
import { supabase } from './supabaseClient'
import {
  gorevDurumGuncelle,
  planDetayGetir,
  planiSil,
  planlariListele,
} from './planService'
import {
  AURORA_PALETLERI,
  baslangicPaletiAl,
  baslangicTemasiAl,
  dersRenkHaritasiOlustur,
  temayiUygula,
  turkceAnahtar,
} from './theme'
import AuthScreen from './components/AuthScreen'
import TakvimIndirModal from './components/TakvimIndirModal'
import PomodoroKart, { PomodoroNoktalari } from './components/PomodoroKart'
import PomodoroSekmesi from './components/PomodoroSekmesi'
import AyarlarSekmesi from './components/AyarlarSekmesi'
import {
  VARSAYILAN_POMO_AYARLARI,
  asamaSuresiSn,
  pomoAyarlariniKaydet,
  pomoAyarlariniOku,
  pomodoroToplamHesapla,
  sureFormatla,
} from './pomodoroUtils'

const API_BASE =
  import.meta.env.VITE_API_BASE ?? (import.meta.env.DEV ? 'http://localhost:8000' : '')

const POMO_KAYIT_ANAHTARI = 'sinav_pomo_sayilari_v1'

const URETIM_ADIMLARI = [
  'Sınav tarihlerini ve kalan günleri sıralıyorum',
  'Ders zorluklarına göre çalışma ağırlığı veriyorum',
  'Blokları günlere dağıtıp Pomodoro ritmine bölüyorum',
  'Sınav günü ve blok süresi kurallarını doğruluyorum',
]

const MENULER = [
  { id: 'bugun', etiket: 'Bugün', mobilEtiket: 'Bugün', Ikon: Sun },
  { id: 'takvim', etiket: 'Takvim', mobilEtiket: 'Takvim', Ikon: Calendar },
  { id: 'pomodoro', etiket: 'Pomodoro', mobilEtiket: 'Odak', Ikon: Timer },
  { id: 'yeni', etiket: 'Yeni Plan', mobilEtiket: 'Yeni', Ikon: Plus },
  { id: 'gecmis', etiket: 'Geçmiş', mobilEtiket: 'Geçmiş', Ikon: History },
  { id: 'ayarlar', etiket: 'Ayarlar', mobilEtiket: 'Ayarlar', Ikon: Settings },
]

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

function gunFarkiHesapla(hedefIso, bugunIso) {
  const h = new Date(`${hedefIso}T00:00:00`)
  const b = new Date(`${bugunIso}T00:00:00`)
  return Math.round((h - b) / 86400000)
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
    const anahtar = turkceAnahtar(d.ad)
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
  if (tamamlananSayisi > 0) return true

  const ilkGunTarihi = plan?.gunluk_plan?.[0]?.tarih
  if (ilkGunTarihi && ilkGunTarihi < bugunIso) return true

  if (Number(plan?.gunluk_saat) !== Number(gunlukSaat)) return true

  const kayitliDersler = plan?.dersler || []
  if (kayitliDersler.length !== aktifDersler.length) return true

  for (let i = 0; i < aktifDersler.length; i += 1) {
    const k = kayitliDersler[i] || {}
    const a = aktifDersler[i]
    if (
      turkceAnahtar(k.ad) !== turkceAnahtar(a.ad) ||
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

function formatKisaGun(isoDate) {
  try {
    const d = new Date(`${isoDate}T00:00:00`)
    const gunAdi = new Intl.DateTimeFormat('tr-TR', { weekday: 'short' }).format(d)
    return { gunAdi, gunSayi: d.getDate() }
  } catch {
    return { gunAdi: isoDate, gunSayi: '' }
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

function dakikaFormatla(toplamDk) {
  const dk = Number(toplamDk) || 0
  if (dk >= 60) {
    const saat = Math.floor(dk / 60)
    const kalan = dk % 60
    return kalan > 0 ? `${saat} sa ${kalan} dk` : `${saat} saat`
  }
  return `${dk} dk`
}

function hafifZilCal() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(660, ctx.currentTime)
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.18)
    gain.gain.setValueAtTime(0.08, ctx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.55)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + 0.55)
  } catch {
    // Ses izni yoksa sessiz devam et
  }
}

function kayitliPomoSayilariniOku() {
  try {
    const ham = localStorage.getItem(POMO_KAYIT_ANAHTARI)
    return ham ? JSON.parse(ham) : {}
  } catch {
    return {}
  }
}

export default function App() {
  // Tema ve Aurora v2 palet durumu
  const [tema, setTema] = useState(baslangicTemasiAl)
  const [paletId, setPaletId] = useState(baslangicPaletiAl)
  const [paletMenuAcik, setPaletMenuAcik] = useState(false)

  // Navigasyon durumu
  const [aktifSekme, setAktifSekme] = useState('bugun')
  const [takvimGorunumu, setTakvimGorunumu] = useState('sutun') // 'sutun' | 'liste'
  const [haftaSayfasi, setHaftaSayfasi] = useState(0)
  const [seciliGunTarihi, setSeciliGunTarihi] = useState('')
  const [duzenlemeAcik, setDuzenlemeAcik] = useState(false)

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
  const [acikKonuIdleri, setAcikKonuIdleri] = useState(() => new Set([1, 2]))
  const [gunlukSaat, setGunlukSaat] = useState(4)

  // Aktif plan ve geçmiş planlar
  const [plan, setPlan] = useState(null)
  const [gecmisPlanlar, setGecmisPlanlar] = useState([])
  const [planAciliyor, setPlanAciliyor] = useState(false)

  // Yükleme, bildirim ve hata durumları
  const [yukleniyor, setYukleniyor] = useState(false)
  const [uretimAdimIndeksi, setUretimAdimIndeksi] = useState(0)
  const [dengeleniyor, setDengeleniyor] = useState(false)
  const [icsModalAcik, setIcsModalAcik] = useState(false)
  const [krediBilgiAcik, setKrediBilgiAcik] = useState(false)
  const [hata, setHata] = useState('')
  const [dengelemeUyarisi, setDengelemeUyarisi] = useState('')
  const [bildirim, setBildirim] = useState('')
  const [sunucuDurumu, setSunucuDurumu] = useState({
    kontrolEdildi: false,
    bagli: true,
    apiKeyHazir: true,
    supabaseSecretHazir: true,
    model: '',
  })

  // Takvime bağlı Pomodoro durumu ve ayarları
  const [pomoAyarlari, setPomoAyarlari] = useState(pomoAyarlariniOku)
  const [aktifGorevId, setAktifGorevId] = useState(null)
  const [pomoAsama, setPomoAsama] = useState('odak') // 'odak' | 'kisa' | 'uzun'
  const [pomoKalanSn, setPomoKalanSn] = useState(() =>
    asamaSuresiSn('odak', pomoAyarlariniOku())
  )
  const [pomoCalisiyor, setPomoCalisiyor] = useState(false)
  const [pomoOdakSayaci, setPomoOdakSayaci] = useState(0)
  const [pomoSayilari, setPomoSayilari] = useState(kayitliPomoSayilariniOku)

  const bildirimZamanlayiciRef = useRef(null)
  const paletMenuRef = useRef(null)

  // Palet menüsü açıkken dışarı tıklanınca veya Escape'e basılınca kapat
  useEffect(() => {
    if (!paletMenuAcik) return
    const disariTiklama = (e) => {
      if (paletMenuRef.current && !paletMenuRef.current.contains(e.target)) {
        setPaletMenuAcik(false)
      }
    }
    const klavyeKapat = (e) => {
      if (e.key === 'Escape') setPaletMenuAcik(false)
    }
    document.addEventListener('mousedown', disariTiklama)
    document.addEventListener('keydown', klavyeKapat)
    return () => {
      document.removeEventListener('mousedown', disariTiklama)
      document.removeEventListener('keydown', klavyeKapat)
    }
  }, [paletMenuAcik])

  const kisaBildirimGoster = useCallback((mesaj) => {
    setBildirim(mesaj)
    if (bildirimZamanlayiciRef.current) {
      clearTimeout(bildirimZamanlayiciRef.current)
    }
    bildirimZamanlayiciRef.current = setTimeout(() => {
      setBildirim('')
    }, 3200)
  }, [])

  // Tema ve renk paletini DOM'a uygula
  useEffect(() => {
    temayiUygula(tema, paletId)
  }, [tema, paletId])

  // Pomodoro ayarlarını tarayıcıda sakla
  useEffect(() => {
    pomoAyarlariniKaydet(pomoAyarlari)
  }, [pomoAyarlari])

  // Pomodoro sayılarını tarayıcıda sakla
  useEffect(() => {
    try {
      localStorage.setItem(POMO_KAYIT_ANAHTARI, JSON.stringify(pomoSayilari))
    } catch {
      // yoksay
    }
  }, [pomoSayilari])

  // Plan üretilirken adım animasyonu ilerlet
  useEffect(() => {
    if (!yukleniyor && !dengeleniyor) return
    const timer = setInterval(() => {
      setUretimAdimIndeksi((onceki) =>
        onceki < URETIM_ADIMLARI.length - 1 ? onceki + 1 : onceki
      )
    }, 1800)
    return () => clearInterval(timer)
  }, [yukleniyor, dengeleniyor])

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
        setPomoCalisiyor(false)
      }
    })

    return () => subscription.unsubscribe()
  }, [])

  const formuPlanaSenkronla = useCallback((detay) => {
    if (detay?.dersler?.length > 0) {
      const yeniDersler = detay.dersler.map((d, i) => ({
        id: Date.now() + i,
        ad: d.ad || '',
        sinav_tarihi: d.sinav_tarihi || getFutureDate(7),
        zorluk: Number(d.zorluk) || 3,
        konular: d.konular || '',
      }))
      setDersler(yeniDersler)
      setAcikKonuIdleri(
        new Set(yeniDersler.filter((d) => d.konular.trim()).map((d) => d.id))
      )
    }
    if (detay?.gunluk_saat) {
      setGunlukSaat(detay.gunluk_saat)
    }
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

        if (liste.length > 0) {
          const sonPlan = await planDetayGetir(liste[0].id)
          if (!iptal) {
            setPlan(sonPlan)
            formuPlanaSenkronla(sonPlan)
            setAktifSekme('bugun')
          }
        } else {
          setAktifSekme('yeni')
        }
      } catch (err) {
        console.error('Kullanıcı verileri yüklenemedi:', err)
      }
    }

    kullaniciVerileriniYukle()
    return () => {
      iptal = true
    }
  }, [session?.user?.id, formuPlanaSenkronla])

  // Backend sağlık durumunu kontrol et
  useEffect(() => {
    fetch(`${API_BASE}/api/health`)
      .then((res) => res.json())
      .then((data) => {
        setSunucuDurumu({
          kontrolEdildi: true,
          bagli: true,
          apiKeyHazir: Boolean(data.api_key_hazir),
          supabaseSecretHazir: Boolean(data.supabase_secret_hazir),
          model: data.model || '',
        })
      })
      .catch(() => {
        setSunucuDurumu({
          kontrolEdildi: true,
          bagli: false,
          apiKeyHazir: false,
          supabaseSecretHazir: false,
          model: '',
        })
      })
  }, [])

  const bugunIso = getFutureDate(0)

  // Plandaki tüm görevleri düz liste olarak çıkar (Pomodoro eşleştirmesi için)
  const tumGorevler = useMemo(() => {
    if (!plan?.gunluk_plan) return []
    const liste = []
    plan.gunluk_plan.forEach((gun) => {
      gun.calisma_bloklari.forEach((blok) => {
        liste.push({ ...blok, tarih: gun.tarih })
      })
    })
    return liste
  }, [plan])

  // Aktif Pomodoro görevini belirle (seçili görev bittiyse sıradaki tamamlanmamış göreve geç)
  const aktifGorev = useMemo(() => {
    if (tumGorevler.length === 0) return null
    const secili = tumGorevler.find((g) => g.id === aktifGorevId && !g.tamamlandi)
    if (secili) return secili

    // Önce bugünün tamamlanmamış ilk bloğuna, yoksa plandaki ilk tamamlanmamış bloğa odaklan
    const bugununIlki = tumGorevler.find((g) => g.tarih === bugunIso && !g.tamamlandi)
    if (bugununIlki) return bugununIlki

    return tumGorevler.find((g) => !g.tamamlandi) || null
  }, [tumGorevler, aktifGorevId, bugunIso])

  // Ders -> Aurora v2 renk değişkeni eşleştirmesi
  const dersRengiAl = useMemo(
    () => dersRenkHaritasiOlustur(plan?.dersler || dersler, plan?.gunluk_plan || []),
    [plan, dersler]
  )

  // Tik atıldığında anında arayüzü güncelle ve Supabase'e kaydet
  const blokToggle = useCallback(async (gorevId, mevcutDurum) => {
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

    if (yeniDurum && gorevId === aktifGorevId) {
      setPomoCalisiyor(false)
      setPomoAsama('odak')
      setPomoKalanSn(asamaSuresiSn('odak', pomoAyarlari))
    }

    try {
      await gorevDurumGuncelle(gorevId, yeniDurum)
    } catch (err) {
      durumUygula(mevcutDurum)
      setHata('Görev durumu kaydedilemedi: ' + err.message)
    }
  }, [aktifGorevId, pomoAyarlari])

  // Pomodoro zamanlayıcı ve aşama tamamlama döngüsü
  const pomoDurumRef = useRef({})
  useEffect(() => {
    pomoDurumRef.current = {
      pomoAsama,
      pomoAyarlari,
      aktifGorev,
      pomoSayilari,
      pomoOdakSayaci,
      blokToggle,
      kisaBildirimGoster,
    }
  })

  const asamaTamamla = useCallback(() => {
    const {
      pomoAsama: asama,
      pomoAyarlari: ayarlar,
      aktifGorev: gorev,
      pomoSayilari: sayilar,
      pomoOdakSayaci: odakSayaci,
      blokToggle: toggleFn,
      kisaBildirimGoster: bildirimFn,
    } = pomoDurumRef.current

    if (ayarlar.sesAcik) {
      hafifZilCal()
    }

    if (asama === 'odak') {
      const yeniOdakSayaci = odakSayaci + 1
      const uzunMolaZamani = yeniOdakSayaci % ayarlar.uzunMolaAraligi === 0
      setPomoOdakSayaci(yeniOdakSayaci)

      if (gorev) {
        const toplamPomo = pomodoroToplamHesapla(gorev.sure_dk, ayarlar.odakDk)
        const yeniTamamlanan = (sayilar[gorev.id] || 0) + 1
        setPomoSayilari((prev) => ({ ...prev, [gorev.id]: yeniTamamlanan }))

        if (ayarlar.otomatikTamamla && yeniTamamlanan >= toplamPomo && !gorev.tamamlandi) {
          toggleFn(gorev.id, false)
          bildirimFn(
            `✓ "${gorev.konu}" tamamlandı ve takvimde işaretlendi! Şimdi ${uzunMolaZamani ? ayarlar.uzunMolaDk : ayarlar.kisaMolaDk} dk mola.`
          )
        } else {
          bildirimFn(
            `Odak tamamlandı! Şimdi ${uzunMolaZamani ? `${ayarlar.uzunMolaDk} dk uzun` : `${ayarlar.kisaMolaDk} dk kısa`} mola zamanı.`
          )
        }
      } else {
        bildirimFn('Odak süresi tamamlandı! Mola zamanı.')
      }

      const sonrakiAsama = uzunMolaZamani ? 'uzun' : 'kisa'
      setPomoAsama(sonrakiAsama)
      setPomoKalanSn(asamaSuresiSn(sonrakiAsama, ayarlar))
      setPomoCalisiyor(Boolean(ayarlar.otomatikMola))
    } else {
      setPomoCalisiyor(false)
      setPomoAsama('odak')
      const tamamlanan = gorev && !gorev.tamamlandi ? sayilar[gorev.id] || 0 : 0
      setPomoKalanSn(asamaSuresiSn('odak', ayarlar, gorev?.tamamlandi ? null : gorev, tamamlanan))
      bildirimFn('Mola bitti! Sıradaki odak seansına hazırsın.')
    }
  }, [])

  // Date.now() tabanlı zamanlayıcı: telefon ekranı kilitlense veya sekme arka plana geçse bile sapma yapmaz
  useEffect(() => {
    if (!pomoCalisiyor) return

    const bitisZamaniMs = Date.now() + pomoKalanSn * 1000
    let bitti = false

    const guncelle = () => {
      if (bitti) return
      const kalan = Math.ceil((bitisZamaniMs - Date.now()) / 1000)
      if (kalan <= 0) {
        bitti = true
        clearInterval(interval)
        setPomoKalanSn(0)
        asamaTamamla()
      } else {
        setPomoKalanSn(kalan)
      }
    }

    const interval = setInterval(guncelle, 500)
    const gorunurlukDegisti = () => {
      if (document.visibilityState === 'visible') guncelle()
    }
    document.addEventListener('visibilitychange', gorunurlukDegisti)

    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', gorunurlukDegisti)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pomoCalisiyor, pomoAsama, aktifGorev?.id, asamaTamamla])

  // Sayaç çalışırken sekme başlığında süreyi göster
  useEffect(() => {
    if (pomoCalisiyor) {
      const etiket = aktifGorev ? aktifGorev.ders : 'Odak'
      document.title = `${sureFormatla(pomoKalanSn)} · ${etiket} — Sınav Takvimi`
    } else {
      document.title = 'Sınav Takvimi Planlayıcı — AI Çalışma Asistanı'
    }
  }, [pomoCalisiyor, pomoKalanSn, aktifGorev])

  const goreveOdakla = (gorev) => {
    setAktifGorevId(gorev.id)
    setPomoAsama('odak')
    const oncekiSeans = pomoSayilari[gorev.id] || 0
    setPomoKalanSn(asamaSuresiSn('odak', pomoAyarlari, gorev, oncekiSeans))
    setPomoCalisiyor(true)
    kisaBildirimGoster(`▶ "${gorev.konu}" için Pomodoro başlatıldı`)
  }

  const pomoAyarGuncelle = (alan, deger) => {
    const guncel = { ...pomoAyarlari, [alan]: deger }
    setPomoAyarlari(guncel)
    if (!pomoCalisiyor) {
      if (
        (alan === 'odakDk' && pomoAsama === 'odak') ||
        (alan === 'kisaMolaDk' && pomoAsama === 'kisa') ||
        (alan === 'uzunMolaDk' && pomoAsama === 'uzun')
      ) {
        const onceki = aktifGorev ? pomoSayilari[aktifGorev.id] || 0 : 0
        setPomoKalanSn(asamaSuresiSn(pomoAsama, guncel, aktifGorev, onceki))
      }
    }
  }

  const pomoAyarlariniSifirla = () => {
    const varsayilan = { ...VARSAYILAN_POMO_AYARLARI }
    setPomoAyarlari(varsayilan)
    if (!pomoCalisiyor) {
      const onceki = aktifGorev ? pomoSayilari[aktifGorev.id] || 0 : 0
      setPomoKalanSn(asamaSuresiSn(pomoAsama, varsayilan, aktifGorev, onceki))
    }
    kisaBildirimGoster('Pomodoro ayarları varsayılana döndürüldü.')
  }

  const pomoAsamaSec = (yeniAsama) => {
    setPomoCalisiyor(false)
    setPomoAsama(yeniAsama)
    const onceki = aktifGorev ? pomoSayilari[aktifGorev.id] || 0 : 0
    setPomoKalanSn(asamaSuresiSn(yeniAsama, pomoAyarlari, aktifGorev, onceki))
  }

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
    setDersler((prev) => prev.map((d) => (d.id === id ? { ...d, [alan]: deger } : d)))
  }

  const altKonuAcKapat = (id) => {
    setAcikKonuIdleri((prev) => {
      const yeni = new Set(prev)
      if (yeni.has(id)) yeni.delete(id)
      else yeni.add(id)
      return yeni
    })
  }

  const gecmisListeyiYenile = async () => {
    if (!session?.user?.id) return
    const liste = await planlariListele(session.user.id)
    setGecmisPlanlar(liste)
  }

  const handlePlanSec = async (planId) => {
    if (plan?.id === planId) {
      setAktifSekme('bugun')
      return
    }
    setHata('')
    setDengelemeUyarisi('')
    setPlanAciliyor(true)
    try {
      const detay = await planDetayGetir(planId)
      setPlan(detay)
      formuPlanaSenkronla(detay)
      setSeciliGunTarihi('')
      setHaftaSayfasi(0)
      setPomoCalisiyor(false)
      setPomoAsama('odak')
      setPomoKalanSn(asamaSuresiSn('odak', pomoAyarlari))
      setAktifSekme('bugun')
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
        setPomoCalisiyor(false)
        if (yeniListe.length > 0) {
          const sonraki = await planDetayGetir(yeniListe[0].id)
          setPlan(sonraki)
          formuPlanaSenkronla(sonraki)
        } else {
          setPlan(null)
        }
      }
      kisaBildirimGoster('Plan silindi.')
    } catch (err) {
      setHata('Plan silinemedi: ' + err.message)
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

    const dogrulamaHatasi = dersListesiniDogrula(gecerliDersler, bugunIso)
    if (dogrulamaHatasi) {
      setHata(dogrulamaHatasi)
      return
    }

    setUretimAdimIndeksi(0)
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

      setPlan(data)
      formuPlanaSenkronla(data)
      setSeciliGunTarihi('')
      setHaftaSayfasi(0)
      setPlanBasligi('')
      setPomoCalisiyor(false)
      setPomoAsama('odak')
      setPomoKalanSn(asamaSuresiSn('odak', pomoAyarlari))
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
      setAktifSekme('bugun')
      kisaBildirimGoster('Çalışma takvimin hazır!')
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

    setUretimAdimIndeksi(0)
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

      setPlan(data)
      formuPlanaSenkronla(data)
      setSeciliGunTarihi('')
      setHaftaSayfasi(0)
      setDuzenlemeAcik(false)
      setPomoCalisiyor(false)
      setPomoAsama('odak')
      setPomoKalanSn(asamaSuresiSn('odak', pomoAyarlari))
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
      kisaBildirimGoster('Takvim kalan günlere göre yeniden dengelendi!')
    } catch (err) {
      setDengelemeUyarisi(err.message || 'Sunucuya bağlanılamadı.')
    } finally {
      setDengeleniyor(false)
    }
  }

  // Hesaplanmış özet veriler
  const toplamBlok = tumGorevler.length
  const bitenBlok = tumGorevler.filter((b) => b.tamamlandi).length
  const ilerlemeYuzdesi = toplamBlok > 0 ? Math.round((bitenBlok / toplamBlok) * 100) : 0
  const toplamPlanlananDk = tumGorevler.reduce((acc, b) => acc + (b.sure_dk || 0), 0)

  const yaklasanSinavlar = useMemo(() => {
    const kaynak = plan?.dersler || []
    return kaynak
      .map((d) => ({
        ...d,
        kalanGun: gunFarkiHesapla(d.sinav_tarihi, bugunIso),
      }))
      .filter((d) => d.kalanGun >= 0)
      .sort((a, b) => a.sinav_tarihi.localeCompare(b.sinav_tarihi))
  }, [plan, bugunIso])

  const sinavTarihiHaritasi = useMemo(() => {
    const m = new Map()
    ;(plan?.dersler || []).forEach((d) => {
      if (!d.sinav_tarihi) return
      const mevcut = m.get(d.sinav_tarihi) || []
      mevcut.push(d.ad)
      m.set(d.sinav_tarihi, mevcut)
    })
    return m
  }, [plan])

  const seciliGun = useMemo(() => {
    if (!plan?.gunluk_plan?.length) return null
    if (seciliGunTarihi) {
      const eslesen = plan.gunluk_plan.find((g) => g.tarih === seciliGunTarihi)
      if (eslesen) return eslesen
    }
    const bugunVar = plan.gunluk_plan.find((g) => g.tarih === bugunIso)
    const yaklasanGun = plan.gunluk_plan.find((g) => g.tarih >= bugunIso)
    return bugunVar || yaklasanGun || plan.gunluk_plan[0]
  }, [plan, seciliGunTarihi, bugunIso])

  const seciliGunToplamDk = seciliGun
    ? seciliGun.calisma_bloklari.reduce((acc, b) => acc + b.sure_dk, 0)
    : 0
  const seciliGunBitenSayisi = seciliGun
    ? seciliGun.calisma_bloklari.filter((b) => b.tamamlandi).length
    : 0

  // Sütun görünümü için 7'şer günlük sayfalar
  const toplamHaftaSayfasi = plan?.gunluk_plan?.length
    ? Math.ceil(plan.gunluk_plan.length / 7)
    : 1
  const gorunenHaftaGunleri = plan?.gunluk_plan
    ? plan.gunluk_plan.slice(haftaSayfasi * 7, haftaSayfasi * 7 + 7)
    : []

  const temaDegistir = () => setTema((t) => (t === 'dark' ? 'light' : 'dark'))

  // Ortak görev satırı bileşeni (Bugün ve Detaylı Takvim için)
  const gorevSatiriRender = (blok) => {
    const bitti = Boolean(blok.tamamlandi)
    const aktifMi = aktifGorev?.id === blok.id && !bitti
    const renk = dersRengiAl(blok.ders)
    const toplamPomo = pomodoroToplamHesapla(blok.sure_dk, pomoAyarlari.odakDk)
    const tamamlananPomo = pomoSayilari[blok.id] || 0

    return (
      <div
        key={blok.id}
        className="flex items-start gap-2.5 rounded-xl border px-3 py-3 transition sm:items-center sm:gap-3 sm:py-2.5"
        style={{
          borderLeft: `3px solid ${renk}`,
          borderColor: aktifMi
            ? `color-mix(in srgb, ${renk} 45%, var(--line))`
            : 'var(--line)',
          backgroundColor: aktifMi
            ? `color-mix(in srgb, ${renk} 8%, var(--surface))`
            : 'var(--surface-subtle)',
          opacity: bitti ? 0.55 : 1,
        }}
      >
        <button
          type="button"
          onClick={() => blokToggle(blok.id, bitti)}
          aria-label={bitti ? 'Tamamlandı işaretini kaldır' : 'Tamamlandı olarak işaretle'}
          className="mt-0.5 flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md border transition sm:mt-0 sm:h-5.5 sm:w-5.5"
          style={{
            borderColor: bitti
              ? renk
              : 'color-mix(in srgb, var(--text) 28%, transparent)',
            backgroundColor: bitti ? renk : 'transparent',
            color: bitti ? '#ffffff' : 'transparent',
          }}
        >
          <Check className="h-3.5 w-3.5 stroke-[2.5]" />
        </button>

        <div
          onClick={() => blokToggle(blok.id, bitti)}
          className="min-w-0 flex-1 cursor-pointer"
        >
          <p
            className={`line-clamp-2 text-sm font-semibold leading-snug sm:truncate ${
              bitti ? 'line-through' : ''
            }`}
            style={{ color: 'var(--text)' }}
          >
            {blok.konu}
          </p>
          <div
            className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs"
            style={{ color: 'var(--muted)' }}
          >
            <span className="font-semibold" style={{ color: renk }}>
              {blok.ders}
            </span>
            <span>·</span>
            <span>{blok.odak}</span>
            <span>·</span>
            <span>{blok.sure_dk} dk</span>
            <span className="sm:hidden">
              <PomodoroNoktalari
                toplam={toplamPomo}
                tamamlanan={tamamlananPomo}
                bitti={bitti}
                aktifCalisiyor={aktifMi && pomoCalisiyor && pomoAsama === 'odak'}
                renk={renk}
              />
            </span>
          </div>
        </div>

        <div className="hidden sm:block">
          <PomodoroNoktalari
            toplam={toplamPomo}
            tamamlanan={tamamlananPomo}
            bitti={bitti}
            aktifCalisiyor={aktifMi && pomoCalisiyor && pomoAsama === 'odak'}
            renk={renk}
          />
        </div>

        {!bitti &&
          (aktifMi ? (
            <span
              className="mt-0.5 inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[11px] font-bold sm:mt-0 sm:py-1"
              style={{
                backgroundColor: `color-mix(in srgb, ${renk} 16%, transparent)`,
                color: 'var(--text)',
              }}
            >
              <i
                className={`inline-block h-1.5 w-1.5 rounded-full ${
                  pomoCalisiyor ? 'au-blink' : ''
                }`}
                style={{ backgroundColor: renk }}
              />
              {pomoCalisiyor ? (pomoAsama === 'odak' ? 'Odakta' : 'Molada') : 'Sırada'}
            </span>
          ) : (
            <button
              type="button"
              onClick={() => goreveOdakla(blok)}
              className="mt-0.5 inline-flex min-h-[34px] shrink-0 cursor-pointer items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition hover:opacity-90 sm:mt-0 sm:min-h-0 sm:px-2.5"
              style={{
                borderColor: 'var(--line)',
                color: 'var(--muted)',
              }}
            >
              <Play className="h-3 w-3 fill-current" style={{ color: renk }} />
              Odakla
            </button>
          ))}
      </div>
    )
  }

  if (oturumKontrolEdiliyor) {
    return (
      <div className="relative flex min-h-screen items-center justify-center">
        <div className="au-ambient">
          <i className="orb orb-1" />
          <i className="orb orb-2" />
          <i className="orb orb-3" />
        </div>
        <div
          className="relative z-10 flex items-center gap-2.5 text-sm font-medium"
          style={{ color: 'var(--muted)' }}
        >
          <Loader2 className="h-5 w-5 animate-spin" style={{ color: 'var(--c1)' }} />
          Oturum kontrol ediliyor...
        </div>
      </div>
    )
  }

  if (!session) {
    return (
      <AuthScreen
        tema={tema}
        onTemaDegistir={temaDegistir}
        paletId={paletId}
        onPaletSec={setPaletId}
      />
    )
  }

  const ilkSinav = yaklasanSinavlar[0] || null
  const digerSinavlar = yaklasanSinavlar.slice(1)
  const aktifGorevTamamlananSeans = aktifGorev ? pomoSayilari[aktifGorev.id] || 0 : 0
  const pomoToplamSn = asamaSuresiSn(
    pomoAsama,
    pomoAyarlari,
    aktifGorev,
    aktifGorevTamamlananSeans
  )
  const pomoYuzde =
    pomoToplamSn > 0 ? Math.round((1 - pomoKalanSn / pomoToplamSn) * 100) : 0
  const bekleyenGorevler = tumGorevler.filter((g) => !g.tamamlandi)

  return (
    <div className="pb-safe-nav relative min-h-[100dvh] md:pb-12">
      {/* Aurora v2 Arka Plan Yumuşak Işık Küreleri */}
      <div className="au-ambient">
        <i className="orb orb-1" />
        <i className="orb orb-2" />
        <i className="orb orb-3" />
      </div>

      <div className="relative z-10 mx-auto max-w-6xl px-3 pt-3 sm:px-5 sm:pt-4">
        {/* AURORA v2 YÜZEN ÜST MENÜ */}
        <header className="au-card relative z-30 mb-3.5 flex items-center justify-between gap-2 px-3 py-2.5 sm:mb-4 sm:gap-3 sm:px-4">
          {/* Logo */}
          <div className="flex min-w-0 items-center gap-2">
            <span
              className="inline-block h-7 w-7 shrink-0 rounded-lg"
              style={{
                background: 'linear-gradient(135deg, var(--c1), var(--c2))',
                boxShadow: '0 4px 14px -3px color-mix(in srgb, var(--c1) 60%, transparent)',
              }}
            />
            <span
              className="truncate text-sm font-bold tracking-tight sm:text-base"
              style={{ color: 'var(--text)' }}
            >
              Sınav Takvimi
            </span>

            {/* Başka sekmedeyken çalışan Pomodoro mini göstergesi */}
            {pomoCalisiyor && aktifSekme !== 'bugun' && aktifSekme !== 'pomodoro' && (
              <button
                type="button"
                onClick={() => setAktifSekme('pomodoro')}
                className="font-mono-num ml-0.5 inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold sm:ml-1 sm:px-2.5 sm:py-1 sm:text-xs"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--c1) 14%, transparent)',
                  borderColor: 'color-mix(in srgb, var(--c1) 35%, transparent)',
                  color: 'var(--text)',
                }}
              >
                <i
                  className="au-blink inline-block h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: 'var(--c1)' }}
                />
                {sureFormatla(pomoKalanSn)}
              </button>
            )}
          </div>

          {/* Orta Hap Sekmeler (Yalnızca Tablet ve Masaüstünde; Mobilde Alt Dock Kullanılır) */}
          <nav
            aria-label="Ana menü"
            className="hidden items-center gap-1 rounded-xl p-1 md:flex"
            style={{ backgroundColor: 'var(--surface-subtle)' }}
          >
            {MENULER.map(({ id, etiket, Ikon }) => {
              const aktif = aktifSekme === id
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setHata('')
                    setDengelemeUyarisi('')
                    setAktifSekme(id)
                  }}
                  className="flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[13px] font-semibold transition lg:px-3.5"
                  style={
                    aktif
                      ? {
                          backgroundColor:
                            'color-mix(in srgb, var(--c1) 15%, var(--surface))',
                          border: '1px solid color-mix(in srgb, var(--c1) 32%, transparent)',
                          color: 'var(--text)',
                        }
                      : {
                          border: '1px solid transparent',
                          color: 'var(--muted)',
                        }
                  }
                >
                  <Ikon
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: aktif ? 'var(--c1)' : 'currentColor' }}
                  />
                  <span>{etiket}</span>
                  {id === 'gecmis' && gecmisPlanlar.length > 0 && (
                    <span
                      className="hidden rounded-full px-1.5 py-0.2 text-[10px] font-bold lg:inline-block"
                      style={{
                        backgroundColor: 'color-mix(in srgb, var(--text) 9%, transparent)',
                        color: 'var(--muted)',
                      }}
                    >
                      {gecmisPlanlar.length}
                    </span>
                  )}
                </button>
              )
            })}
          </nav>

          {/* Sağ Araçlar: Kredi + Palet + Tema + (Masaüstünde Çıkış; Mobilde Ayarlar'da) */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {sunucuDurumu.kontrolEdildi &&
              (!sunucuDurumu.bagli ||
                !sunucuDurumu.apiKeyHazir ||
                !sunucuDurumu.supabaseSecretHazir) && (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] font-semibold text-rose-500">
                  <span className="h-2 w-2 rounded-full bg-rose-500" />
                  <span className="hidden sm:inline">
                    {!sunucuDurumu.bagli ? 'Sunucu Kapalı' : 'Yapılandırma Eksik'}
                  </span>
                </span>
              )}

            {/* Kalan Kredi Rozeti + Anında Açılan Bilgi Balonu */}
            <div
              className="relative"
              onMouseEnter={() => setKrediBilgiAcik(true)}
              onMouseLeave={() => setKrediBilgiAcik(false)}
            >
              <button
                type="button"
                onClick={() => setKrediBilgiAcik((v) => !v)}
                onBlur={() => setKrediBilgiAcik(false)}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 text-xs font-bold transition hover:opacity-90 sm:px-3"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--c1) 12%, transparent)',
                  borderColor: 'color-mix(in srgb, var(--c1) 28%, transparent)',
                  color: 'var(--text)',
                }}
              >
                <Zap className="h-3.5 w-3.5" style={{ color: 'var(--c1)' }} />
                <span>{kredi !== null ? kredi : '...'}</span>
              </button>

              {krediBilgiAcik && (
                <div
                  className="au-card fixed top-16 right-3 left-3 z-40 p-3.5 text-left text-xs shadow-xl sm:absolute sm:top-full sm:right-0 sm:left-auto sm:mt-2 sm:w-64"
                  style={{ backgroundColor: 'var(--surface-solid)' }}
                >
                  <p className="font-bold" style={{ color: 'var(--text)' }}>
                    Haftalık Ücretsiz Kredi ({kredi ?? '...'} / 10)
                  </p>
                  <p className="mt-1 leading-relaxed" style={{ color: 'var(--muted)' }}>
                    Her yeni plan ve yeniden dengeleme 1 kredi kullanır. Kredin her{' '}
                    <strong style={{ color: 'var(--c1)' }}>Pazartesi 00:00&apos;da</strong>{' '}
                    otomatik olarak <strong>10&apos;a</strong> tamamlanır.
                  </p>
                </div>
              )}
            </div>

            {/* Renk Paleti Seçici */}
            <div ref={paletMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setPaletMenuAcik((v) => !v)}
                aria-label="Renk paleti seç"
                title="Renk paletini değiştir"
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border transition hover:opacity-90"
                style={{ borderColor: 'var(--line)', color: 'var(--text)' }}
              >
                <Palette className="h-4 w-4" style={{ color: 'var(--c1)' }} />
              </button>

              {paletMenuAcik && (
                <div
                  className="au-card absolute top-full right-0 z-40 mt-2 w-52 max-w-[calc(100vw-24px)] p-2 text-xs shadow-xl"
                  style={{ backgroundColor: 'var(--surface-solid)' }}
                >
                  <p
                    className="px-2.5 py-1 text-[10px] font-bold tracking-wider uppercase"
                    style={{ color: 'var(--muted)' }}
                  >
                    Aurora v2 Paleti
                  </p>
                  {AURORA_PALETLERI.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setPaletId(p.id)
                        setPaletMenuAcik(false)
                      }}
                      className="flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-2.5 font-semibold transition sm:py-2"
                      style={{
                        backgroundColor:
                          paletId === p.id
                            ? 'color-mix(in srgb, var(--c1) 14%, transparent)'
                            : 'transparent',
                        color: 'var(--text)',
                      }}
                    >
                      <span>{p.ad}</span>
                      <span className="flex">
                        {p.renkler.slice(0, 3).map((hex) => (
                          <i
                            key={hex}
                            className="-ml-1 inline-block h-3.5 w-3.5 rounded-full border"
                            style={{
                              backgroundColor: hex,
                              borderColor: 'var(--surface-solid)',
                            }}
                          />
                        ))}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Açık / Koyu Tema Düğmesi */}
            <button
              type="button"
              onClick={temaDegistir}
              aria-label="Tema değiştir"
              title={tema === 'dark' ? 'Açık moda geç' : 'Koyu moda geç'}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border transition hover:opacity-90"
              style={{ borderColor: 'var(--line)', color: 'var(--text)' }}
            >
              {tema === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {/* Çıkış (Masaüstünde üst çubukta, mobilde Ayarlar sekmesinde) */}
            <button
              type="button"
              onClick={() => supabase.auth.signOut()}
              aria-label="Çıkış yap"
              title={`${session.user.email} — Çıkış Yap`}
              className="hidden h-9 cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition hover:opacity-90 md:flex"
              style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Çıkış</span>
            </button>
          </div>
        </header>

        {/* Kurulum Uyarıları (Yalnızca eksik varsa görünür) */}
        {sunucuDurumu.kontrolEdildi &&
          sunucuDurumu.bagli &&
          sunucuDurumu.apiKeyHazir &&
          !sunucuDurumu.supabaseSecretHazir && (
            <div className="au-card mb-4 flex items-start gap-3 border-amber-500/30 bg-amber-500/10 p-4 text-sm">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-500" />
              <div>
                <p className="font-semibold">Eksik Ayar: SUPABASE_SECRET_KEY</p>
                <p className="mt-0.5 text-xs" style={{ color: 'var(--muted)' }}>
                  <code>backend/ayarlar.env</code> içindeki{' '}
                  <code>SUPABASE_SECRET_KEY=</code> satırına Supabase Secret Key değerini
                  ekleyip kaydet.
                </p>
              </div>
            </div>
          )}

        {sunucuDurumu.kontrolEdildi &&
          sunucuDurumu.bagli &&
          !sunucuDurumu.apiKeyHazir && (
            <div className="au-card mb-4 flex items-start gap-3 border-amber-500/30 bg-amber-500/10 p-4 text-sm">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-500" />
              <div>
                <p className="font-semibold">Eksik Ayar: GEMINI_API_KEY</p>
                <p className="mt-0.5 text-xs" style={{ color: 'var(--muted)' }}>
                  <code>backend/ayarlar.env</code> dosyasına Google AI Studio API anahtarını
                  yapıştırıp kaydet.
                </p>
              </div>
            </div>
          )}

        {/* Plan Yükleniyor Durumu */}
        {planAciliyor ? (
          <div className="au-card flex min-h-[420px] items-center justify-center p-8">
            <div className="flex items-center gap-2.5 text-sm" style={{ color: 'var(--muted)' }}>
              <Loader2 className="h-5 w-5 animate-spin" style={{ color: 'var(--c1)' }} />
              Plan yükleniyor...
            </div>
          </div>
        ) : (
          <>
            {/* =========================================================
                SEKME 1: BUGÜN (AURORA v2 2x2 PANEL)
               ========================================================= */}
            {aktifSekme === 'bugun' && (
              <>
                {!plan ? (
                  <div className="au-card au-shine flex min-h-[430px] flex-col items-center justify-center p-8 text-center">
                    <div
                      className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl"
                      style={{
                        backgroundColor: 'color-mix(in srgb, var(--c1) 14%, transparent)',
                        color: 'var(--c1)',
                      }}
                    >
                      <Sparkles className="h-7 w-7" />
                    </div>
                    <h2 className="text-xl font-bold" style={{ color: 'var(--text)' }}>
                      İlk Sınav Takvimini Oluşturalım
                    </h2>
                    <p
                      className="mt-2 max-w-md text-sm leading-relaxed"
                      style={{ color: 'var(--muted)' }}
                    >
                      Derslerini, sınav tarihlerini ve zorluk derecelerini ekle; yapay zekâ
                      gün gün Pomodoro çalışma bloklarını hazırlayıp sayaca bağlasın.
                    </p>
                    <button
                      type="button"
                      onClick={() => setAktifSekme('yeni')}
                      className="au-btn-primary mt-5 inline-flex cursor-pointer items-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold"
                    >
                      <Plus className="h-4 w-4" />
                      Yeni Plan Oluştur
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                    {/* KART 1 (SOL ÜST): SIRADAKİ SINAV & GERİ SAYIM */}
                    <section className="au-card au-shine flex flex-col justify-between p-4 sm:p-7 lg:col-span-7">
                      <div>
                        <div
                          className="inline-flex max-w-full items-center gap-2 rounded-full border px-3 py-1 text-[11px] font-semibold sm:text-xs"
                          style={{
                            backgroundColor:
                              'color-mix(in srgb, var(--c1) 13%, transparent)',
                            borderColor: 'color-mix(in srgb, var(--c1) 26%, transparent)',
                            color: 'color-mix(in srgb, var(--c1) 75%, var(--text))',
                          }}
                        >
                          <i
                            className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{ backgroundColor: 'var(--c1)' }}
                          />
                          <span className="truncate">
                            {ilkSinav
                              ? `Sıradaki sınav · ${formatTurkishDate(ilkSinav.sinav_tarihi)}`
                              : plan.baslik || 'Aktif Çalışma Planı'}
                          </span>
                        </div>

                        <div className="mt-3 mb-2 text-5xl leading-none font-bold tracking-tighter sm:text-7xl">
                          {ilkSinav ? (
                            ilkSinav.kalanGun === 0 ? (
                              <span className="au-grad-text">Bugün!</span>
                            ) : (
                              <>
                                <span className="au-grad-text">{ilkSinav.kalanGun}</span>{' '}
                                <span>gün</span>
                              </>
                            )
                          ) : (
                            <span className="au-grad-text">%{ilerlemeYuzdesi}</span>
                          )}
                        </div>

                        <p className="text-sm" style={{ color: 'var(--muted)' }}>
                          {ilkSinav ? (
                            <>
                              <strong style={{ color: 'var(--text)' }}>{ilkSinav.ad}</strong>{' '}
                              sınavına kadar · seçili gün{' '}
                              <strong style={{ color: 'var(--text)' }}>
                                {dakikaFormatla(seciliGunToplamDk)}
                              </strong>{' '}
                              planlı, genel ilerleme{' '}
                              <strong style={{ color: 'var(--text)' }}>
                                %{ilerlemeYuzdesi}
                              </strong>
                            </>
                          ) : (
                            <>
                              Toplam {bitenBlok}/{toplamBlok} çalışma bloğu tamamlandı (
                              {dakikaFormatla(toplamPlanlananDk)})
                            </>
                          )}
                        </p>

                        {/* Diğer Yaklaşan Sınav Çipleri */}
                        {digerSinavlar.length > 0 && (
                          <div className="mt-4 flex flex-wrap gap-2">
                            {digerSinavlar.map((s) => {
                              const renk = dersRengiAl(s.ad)
                              return (
                                <span
                                  key={`${s.ad}-${s.sinav_tarihi}`}
                                  className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold"
                                  style={{
                                    backgroundColor: `color-mix(in srgb, ${renk} 10%, var(--surface))`,
                                    borderColor: `color-mix(in srgb, ${renk} 26%, var(--line))`,
                                    color: 'var(--text)',
                                  }}
                                >
                                  <i
                                    className="inline-block h-2 w-2 rounded-full"
                                    style={{ backgroundColor: renk }}
                                  />
                                  {s.ad} · {s.kalanGun === 0 ? 'Bugün' : `${s.kalanGun} gün`}
                                </span>
                              )
                            })}
                          </div>
                        )}
                      </div>

                      {/* İlerleme Çubuğu ve Hızlı Aksiyonlar */}
                      <div className="mt-6 space-y-3.5">
                        <div>
                          <div
                            className="mb-1.5 flex justify-between text-xs font-medium"
                            style={{ color: 'var(--muted)' }}
                          >
                            <span>{plan.baslik || 'Genel İlerleme'}</span>
                            <span className="font-mono-num">
                              {bitenBlok}/{toplamBlok} blok · %{ilerlemeYuzdesi}
                            </span>
                          </div>
                          <div
                            className="h-2 w-full overflow-hidden rounded-full"
                            style={{ backgroundColor: 'var(--line)' }}
                          >
                            <div
                              className="au-grad-bar h-full rounded-full transition-all duration-500"
                              style={{ width: `${ilerlemeYuzdesi}%` }}
                            />
                          </div>
                        </div>

                        {dengelemeUyarisi && (
                          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs font-medium text-amber-500">
                            {dengelemeUyarisi}
                          </div>
                        )}

                        <div className="grid grid-cols-1 gap-2 pt-1 sm:flex sm:flex-wrap sm:items-center">
                          <button
                            type="button"
                            onClick={() => setIcsModalAcik(true)}
                            className="inline-flex min-h-[42px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition hover:opacity-90 sm:min-h-0"
                            style={{
                              borderColor: 'var(--line)',
                              backgroundColor: 'var(--surface-subtle)',
                              color: 'var(--text)',
                            }}
                          >
                            <CalendarPlus
                              className="h-3.5 w-3.5 shrink-0"
                              style={{ color: 'var(--c1)' }}
                            />
                            Takvime Aktar (.ics)
                          </button>

                          <button
                            type="button"
                            onClick={handleYenidenDengele}
                            disabled={dengeleniyor || kredi === 0}
                            className="inline-flex min-h-[42px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0"
                            style={{
                              borderColor: 'var(--line)',
                              backgroundColor: 'var(--surface-subtle)',
                              color: 'var(--text)',
                            }}
                          >
                            <RefreshCw
                              className={`h-3.5 w-3.5 shrink-0 ${dengeleniyor ? 'animate-spin' : ''}`}
                              style={{ color: 'var(--c2)' }}
                            />
                            {dengeleniyor
                              ? 'Dengeleniyor...'
                              : 'Yetişmedi — Yeniden Dengele'}
                          </button>
                        </div>
                      </div>
                    </section>

                    {/* KART 2 (SAĞ ÜST): TAKVİME BAĞLI POMODORO SAYACI */}
                    <div className="lg:col-span-5">
                      <PomodoroKart
                        aktifGorev={aktifGorev}
                        dersRengi={aktifGorev ? dersRengiAl(aktifGorev.ders) : 'var(--c1)'}
                        asama={pomoAsama}
                        ayarlar={pomoAyarlari}
                        kalanSn={pomoKalanSn}
                        toplamSn={pomoToplamSn}
                        calisiyor={pomoCalisiyor}
                        tamamlananPomo={
                          aktifGorev ? pomoSayilari[aktifGorev.id] || 0 : 0
                        }
                        onBaslatDuraklat={() => setPomoCalisiyor((c) => !c)}
                        onSifirla={() => {
                          setPomoCalisiyor(false)
                          setPomoKalanSn(
                            asamaSuresiSn(
                              pomoAsama,
                              pomoAyarlari,
                              aktifGorev,
                              aktifGorevTamamlananSeans
                            )
                          )
                        }}
                        onAsamaAtla={() =>
                          pomoAsamaSec(pomoAsama === 'odak' ? 'kisa' : 'odak')
                        }
                        onAyarlaraGit={() => setAktifSekme('ayarlar')}
                        onYeniPlanAc={() => setAktifSekme('yeni')}
                        tumBloklarBitti={toplamBlok > 0 && bitenBlok === toplamBlok}
                      />
                    </div>

                    {/* KART 3 (SOL ALT): SEÇİLİ GÜNÜN ÇALIŞMA BLOKLARI */}
                    <section className="au-card p-4 sm:p-6 lg:col-span-7">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-base font-bold" style={{ color: 'var(--text)' }}>
                            {seciliGun?.tarih === bugunIso
                              ? 'Bugünün takvimi'
                              : seciliGun
                                ? formatTurkishDate(seciliGun.tarih)
                                : 'Günlük takvim'}
                          </h3>
                          <p className="text-xs" style={{ color: 'var(--muted)' }}>
                            {seciliGun?.tarih === bugunIso
                              ? formatTurkishDate(bugunIso)
                              : 'Sağdaki grafikten başka bir güne de tıklayabilirsin'}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          {seciliGun &&
                            seciliGun.tarih !== bugunIso &&
                            plan.gunluk_plan.some((g) => g.tarih === bugunIso) && (
                              <button
                                type="button"
                                onClick={() => setSeciliGunTarihi(bugunIso)}
                                className="cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-semibold"
                                style={{
                                  borderColor: 'var(--line)',
                                  color: 'var(--c1)',
                                }}
                              >
                                Bugüne dön
                              </button>
                            )}
                          <span className="text-xs font-medium" style={{ color: 'var(--muted)' }}>
                            {seciliGunBitenSayisi}/{seciliGun?.calisma_bloklari.length || 0} blok
                          </span>
                        </div>
                      </div>

                      {seciliGun ? (
                        <div className="space-y-2">
                          {seciliGun.calisma_bloklari.map(gorevSatiriRender)}

                          {seciliGun.gunun_ipucu && (
                            <div
                              className="mt-3 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed"
                              style={{
                                backgroundColor:
                                  'color-mix(in srgb, var(--c1) 9%, transparent)',
                                borderColor:
                                  'color-mix(in srgb, var(--c1) 22%, transparent)',
                                color: 'var(--text)',
                              }}
                            >
                              <Lightbulb
                                className="mt-0.5 h-4 w-4 shrink-0"
                                style={{ color: 'var(--c1)' }}
                              />
                              <span>{seciliGun.gunun_ipucu}</span>
                            </div>
                          )}
                        </div>
                      ) : (
                        <p className="text-xs" style={{ color: 'var(--muted)' }}>
                          Bu planda gösterilecek gün bulunamadı.
                        </p>
                      )}
                    </section>

                    {/* KART 4 (SAĞ ALT): HAFTA / PLAN RİTMİ VE STRATEJİ */}
                    <section className="au-card flex flex-col justify-between p-4 sm:p-6 lg:col-span-5">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-base font-bold" style={{ color: 'var(--text)' }}>
                            Plan ritmi
                          </h3>
                          <span
                            className="inline-flex items-center gap-1 text-xs font-semibold"
                            style={{ color: 'var(--c2)' }}
                          >
                            <Flame className="h-3.5 w-3.5" />
                            {plan.gunluk_plan.length} gün
                          </span>
                        </div>

                        {/* Yığılmış Günlük Sütun Grafiği (Tıklanabilir, mobilde taşmaz) */}
                        <div className="mt-4 flex h-44 items-end gap-1.5 overflow-x-auto pb-1 sm:gap-2">
                          {plan.gunluk_plan.slice(0, 10).map((gun) => {
                            const gunDk = gun.calisma_bloklari.reduce(
                              (acc, b) => acc + b.sure_dk,
                              0
                            )
                            const tavanDk = Math.max((plan.gunluk_saat || 4) * 60, gunDk, 60)
                            const yukseklikYuzde = Math.max(
                              14,
                              Math.round((gunDk / tavanDk) * 100)
                            )
                            const seciliMi = seciliGun?.tarih === gun.tarih
                            const bugunMu = gun.tarih === bugunIso
                            const { gunAdi, gunSayi } = formatKisaGun(gun.tarih)

                            return (
                              <button
                                key={gun.tarih}
                                type="button"
                                onClick={() => setSeciliGunTarihi(gun.tarih)}
                                title={`${formatTurkishDate(gun.tarih)} · ${dakikaFormatla(gunDk)}`}
                                className="flex h-full min-w-[28px] flex-1 cursor-pointer flex-col items-center justify-end gap-1.5"
                              >
                                <div
                                  className="flex w-full max-w-[30px] flex-col-reverse gap-0.5 overflow-hidden rounded-lg transition"
                                  style={{
                                    height: `${yukseklikYuzde}%`,
                                    opacity: seciliMi || bugunMu ? 1 : 0.78,
                                    outline: seciliMi ? '2px solid var(--c1)' : 'none',
                                    outlineOffset: '2px',
                                    boxShadow: bugunMu
                                      ? '0 6px 18px -6px color-mix(in srgb, var(--c1) 55%, transparent)'
                                      : 'none',
                                  }}
                                >
                                  {gun.calisma_bloklari.map((b) => (
                                    <i
                                      key={b.id}
                                      className="block min-h-[4px]"
                                      style={{
                                        backgroundColor: dersRengiAl(b.ders),
                                        flex: b.sure_dk,
                                      }}
                                    />
                                  ))}
                                </div>
                                <span
                                  className="text-[11px] font-semibold"
                                  style={{
                                    color:
                                      seciliMi || bugunMu ? 'var(--text)' : 'var(--muted)',
                                  }}
                                >
                                  {gunAdi}
                                  <span className="hidden sm:inline"> {gunSayi}</span>
                                </span>
                              </button>
                            )
                          })}
                        </div>

                        {/* Ders Renk Lejantı */}
                        <div className="mt-3 flex flex-wrap gap-3 text-xs">
                          {(plan.dersler || []).map((d) => (
                            <span
                              key={d.ad}
                              className="inline-flex items-center gap-1.5"
                              style={{ color: 'var(--muted)' }}
                            >
                              <i
                                className="inline-block h-2 w-2 rounded-full"
                                style={{ backgroundColor: dersRengiAl(d.ad) }}
                              />
                              {d.ad}
                            </span>
                          ))}
                        </div>
                      </div>

                      {plan.genel_strateji && (
                        <p
                          className="mt-4 border-t pt-3 text-xs leading-relaxed"
                          style={{
                            borderColor: 'var(--line)',
                            color: 'var(--muted)',
                          }}
                        >
                          {plan.genel_strateji}
                        </p>
                      )}
                    </section>
                  </div>
                )}
              </>
            )}

            {/* =========================================================
                SEKME 2: TAKVİM (HAFTALIK SÜTUNLAR + DETAYLI LİSTE)
               ========================================================= */}
            {aktifSekme === 'takvim' && (
              <>
                {!plan ? (
                  <div className="au-card flex min-h-[360px] flex-col items-center justify-center p-8 text-center">
                    <p className="text-sm font-semibold">Henüz aktif bir takvimin yok.</p>
                    <button
                      type="button"
                      onClick={() => setAktifSekme('yeni')}
                      className="au-btn-primary mt-4 cursor-pointer rounded-xl px-4 py-2.5 text-xs font-semibold"
                    >
                      Yeni Plan Oluştur
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* Üst Başlık & Araçlar */}
                    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
                      <div>
                        <h2
                          className="text-xl font-bold tracking-tight sm:text-2xl"
                          style={{ color: 'var(--text)' }}
                        >
                          {plan.baslik || 'Çalışma Takvimim'}
                        </h2>
                        <p className="mt-0.5 text-xs" style={{ color: 'var(--muted)' }}>
                          {plan.gunluk_plan.length} çalışma günü · toplam{' '}
                          {dakikaFormatla(toplamPlanlananDk)}
                        </p>
                      </div>

                      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                        {/* Görünüm Seçici */}
                        <div
                          className="grid grid-cols-2 rounded-xl border p-1 text-xs sm:inline-flex"
                          style={{
                            borderColor: 'var(--line)',
                            backgroundColor: 'var(--surface)',
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => setTakvimGorunumu('sutun')}
                            className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 font-semibold sm:py-1.5"
                            style={{
                              backgroundColor:
                                takvimGorunumu === 'sutun'
                                  ? 'color-mix(in srgb, var(--c1) 15%, transparent)'
                                  : 'transparent',
                              color:
                                takvimGorunumu === 'sutun' ? 'var(--text)' : 'var(--muted)',
                            }}
                          >
                            <LayoutGrid className="h-3.5 w-3.5" />
                            Sütunlar
                          </button>
                          <button
                            type="button"
                            onClick={() => setTakvimGorunumu('liste')}
                            className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 font-semibold sm:py-1.5"
                            style={{
                              backgroundColor:
                                takvimGorunumu === 'liste'
                                  ? 'color-mix(in srgb, var(--c1) 15%, transparent)'
                                  : 'transparent',
                              color:
                                takvimGorunumu === 'liste' ? 'var(--text)' : 'var(--muted)',
                            }}
                          >
                            <List className="h-3.5 w-3.5" />
                            Detaylı Liste
                          </button>
                        </div>

                        <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                          <button
                            type="button"
                            onClick={() => setDuzenlemeAcik((v) => !v)}
                            className="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold"
                            style={{
                              borderColor: 'var(--line)',
                              backgroundColor: 'var(--surface)',
                              color: 'var(--text)',
                            }}
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                            <span>Saat / Ders</span>
                            {duzenlemeAcik ? (
                              <ChevronUp className="h-3.5 w-3.5 shrink-0" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => setIcsModalAcik(true)}
                            className="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold"
                            style={{
                              borderColor: 'var(--line)',
                              backgroundColor: 'var(--surface)',
                              color: 'var(--text)',
                            }}
                          >
                            <CalendarPlus
                              className="h-3.5 w-3.5 shrink-0"
                              style={{ color: 'var(--c1)' }}
                            />
                            <span>.ics Aktar</span>
                          </button>

                          <button
                            type="button"
                            onClick={handleYenidenDengele}
                            disabled={dengeleniyor || kredi === 0}
                            className="au-btn-primary col-span-2 inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:col-span-1 sm:min-h-0"
                          >
                            <RefreshCw
                              className={`h-3.5 w-3.5 shrink-0 ${dengeleniyor ? 'animate-spin' : ''}`}
                            />
                            {dengeleniyor ? 'Dengeleniyor...' : 'Yeniden Dengele'}
                          </button>
                        </div>
                      </div>
                    </div>

                    {dengelemeUyarisi && (
                      <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs font-medium text-amber-500">
                        {dengelemeUyarisi}
                      </div>
                    )}

                    {/* Yeniden Dengeleme Öncesi Hızlı Saat / Tarih Düzenleme Çekmecesi */}
                    {duzenlemeAcik && (
                      <div className="au-card space-y-3 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-bold" style={{ color: 'var(--text)' }}>
                            Yeniden Dengeleme Parametreleri
                          </p>
                          <span className="text-xs" style={{ color: 'var(--muted)' }}>
                            Günlük süre veya sınav tarihi değiştiyse güncelleyip{' '}
                            <strong>Yeniden Dengele</strong>&apos;ye basabilirsin.
                          </span>
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                          {dersler.map((d) => (
                            <div
                              key={d.id}
                              className="flex flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:items-center sm:p-2.5"
                              style={{
                                borderColor: 'var(--line)',
                                backgroundColor: 'var(--surface-subtle)',
                              }}
                            >
                              <div className="flex min-w-0 flex-1 items-center gap-2">
                                <i
                                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                                  style={{ backgroundColor: dersRengiAl(d.ad) }}
                                />
                                <input
                                  type="text"
                                  value={d.ad}
                                  onChange={(e) => dersGuncelle(d.id, 'ad', e.target.value)}
                                  className="au-input min-w-0 flex-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                                />
                              </div>
                              <input
                                type="date"
                                min={bugunIso}
                                max={getFutureDate(365)}
                                value={d.sinav_tarihi}
                                onChange={(e) =>
                                  dersGuncelle(d.id, 'sinav_tarihi', e.target.value)
                                }
                                className="au-input w-full rounded-lg px-2.5 py-1.5 text-xs sm:w-auto"
                              />
                            </div>
                          ))}
                        </div>

                        <div className="flex flex-wrap items-center gap-4 pt-1">
                          <label className="text-xs font-semibold" style={{ color: 'var(--muted)' }}>
                            Günlük Çalışma Süresi:{' '}
                            <strong style={{ color: 'var(--text)' }}>{gunlukSaat} saat</strong>
                          </label>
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
                            className="au-range max-w-xs flex-1"
                          />
                        </div>
                      </div>
                    )}

                    {/* HAFTALIK SÜTUN GÖRÜNÜMÜ */}
                    {takvimGorunumu === 'sutun' ? (
                      <div className="space-y-3">
                        {toplamHaftaSayfasi > 1 && (
                          <div className="flex items-center justify-end gap-2 text-xs">
                            {Array.from({ length: toplamHaftaSayfasi }, (_, idx) => (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => setHaftaSayfasi(idx)}
                                className="cursor-pointer rounded-lg border px-3 py-1 font-semibold"
                                style={{
                                  borderColor:
                                    haftaSayfasi === idx ? 'var(--c1)' : 'var(--line)',
                                  backgroundColor:
                                    haftaSayfasi === idx
                                      ? 'color-mix(in srgb, var(--c1) 15%, transparent)'
                                      : 'var(--surface)',
                                  color: 'var(--text)',
                                }}
                              >
                                {idx + 1}. Hafta
                              </button>
                            ))}
                          </div>
                        )}

                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-7">
                          {gorunenHaftaGunleri.map((gun) => {
                            const { gunAdi, gunSayi } = formatKisaGun(gun.tarih)
                            const bugunMu = gun.tarih === bugunIso
                            const gunSinavlari = sinavTarihiHaritasi.get(gun.tarih) || []

                            return (
                              <div
                                key={gun.tarih}
                                className="au-card flex min-h-0 flex-col p-3.5 sm:min-h-[220px] sm:p-3 lg:min-h-[250px]"
                                style={{
                                  outline: bugunMu ? '2px solid var(--c1)' : 'none',
                                  outlineOffset: '2px',
                                }}
                              >
                                <div className="mb-2 flex items-baseline justify-between">
                                  <span
                                    className="text-xs font-medium"
                                    style={{ color: 'var(--muted)' }}
                                  >
                                    {gunAdi}
                                    {bugunMu ? ' · Bugün' : ''}
                                  </span>
                                  <strong
                                    className="text-lg font-bold"
                                    style={{ color: 'var(--text)' }}
                                  >
                                    {gunSayi}
                                  </strong>
                                </div>

                                {gunSinavlari.map((sinavDersi) => (
                                  <div
                                    key={sinavDersi}
                                    className="mb-1.5 rounded-lg px-2 py-1 text-center text-[10px] font-bold tracking-wide text-white uppercase"
                                    style={{ backgroundColor: dersRengiAl(sinavDersi) }}
                                  >
                                    {sinavDersi} sınavı
                                  </div>
                                ))}

                                <div className="space-y-1.5">
                                  {gun.calisma_bloklari.map((b) => {
                                    const renk = dersRengiAl(b.ders)
                                    const bitti = Boolean(b.tamamlandi)
                                    const canli =
                                      aktifGorev?.id === b.id &&
                                      pomoCalisiyor &&
                                      pomoAsama === 'odak'
                                    const tPomo = pomodoroToplamHesapla(
                                      b.sure_dk,
                                      pomoAyarlari.odakDk
                                    )
                                    const dPomo = pomoSayilari[b.id] || 0

                                    return (
                                      <div
                                        key={b.id}
                                        onClick={() => blokToggle(b.id, bitti)}
                                        className="group relative cursor-pointer overflow-hidden rounded-lg p-2 text-xs leading-snug transition"
                                        style={{
                                          backgroundColor: `color-mix(in srgb, ${renk} 14%, transparent)`,
                                          borderLeft: `3px solid ${renk}`,
                                          opacity: bitti ? 0.5 : 1,
                                          boxShadow: canli ? `0 0 0 2px ${renk}` : 'none',
                                        }}
                                      >
                                        <div className="flex items-center justify-between gap-1">
                                          <strong className="truncate text-[11px] font-bold">
                                            {b.ders}
                                            {bitti ? ' ✓' : ''}
                                          </strong>
                                          {!bitti && (
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation()
                                                goreveOdakla({ ...b, tarih: gun.tarih })
                                                setAktifSekme('bugun')
                                              }}
                                              title="Bu bloğa Pomodoro ile odaklan"
                                              className="-m-1 cursor-pointer rounded-md p-1.5 opacity-80 transition hover:opacity-100"
                                              style={{ color: renk }}
                                            >
                                              <Play className="h-3.5 w-3.5 fill-current" />
                                            </button>
                                          )}
                                        </div>
                                        <p
                                          className={`line-clamp-2 text-[11px] ${
                                            bitti ? 'line-through' : ''
                                          }`}
                                          style={{ color: 'var(--text)' }}
                                        >
                                          {b.konu}
                                        </p>
                                        <span
                                          className="mt-1 block text-[10px]"
                                          style={{ color: 'var(--muted)' }}
                                        >
                                          {canli && (
                                            <span
                                              className="au-blink mr-1"
                                              style={{ color: renk }}
                                            >
                                              ●
                                            </span>
                                          )}
                                          {b.sure_dk} dk · {bitti ? tPomo : dPomo}/{tPomo} seans
                                        </span>

                                        {canli && (
                                          <span
                                            className="absolute bottom-0 left-0 h-[3px] transition-all duration-1000"
                                            style={{
                                              width: `${pomoYuzde}%`,
                                              backgroundColor: renk,
                                            }}
                                          />
                                        )}
                                      </div>
                                    )
                                  })}
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    ) : (
                      /* DETAYLI GÜN KARTLARI LİSTESİ */
                      <div className="space-y-3.5">
                        {plan.gunluk_plan.map((gun, gIdx) => {
                          const gunDk = gun.calisma_bloklari.reduce(
                            (acc, b) => acc + b.sure_dk,
                            0
                          )
                          return (
                            <div key={`${gun.tarih}-${gIdx}`} className="au-card p-5">
                              <div
                                className="mb-3 flex items-center justify-between border-b pb-3"
                                style={{ borderColor: 'var(--line)' }}
                              >
                                <div className="flex items-center gap-2">
                                  <Calendar
                                    className="h-4 w-4"
                                    style={{ color: 'var(--c1)' }}
                                  />
                                  <h3 className="font-bold">{formatTurkishDate(gun.tarih)}</h3>
                                </div>
                                <span
                                  className="rounded-lg px-2.5 py-1 text-xs font-semibold"
                                  style={{
                                    backgroundColor: 'var(--surface-subtle)',
                                    color: 'var(--muted)',
                                  }}
                                >
                                  {dakikaFormatla(gunDk)}
                                </span>
                              </div>

                              <div className="space-y-2">
                                {gun.calisma_bloklari.map(gorevSatiriRender)}
                              </div>

                              {gun.gunun_ipucu && (
                                <div
                                  className="mt-3 flex items-start gap-2 rounded-xl px-3.5 py-2.5 text-xs"
                                  style={{
                                    backgroundColor:
                                      'color-mix(in srgb, var(--c1) 9%, transparent)',
                                    color: 'var(--text)',
                                  }}
                                >
                                  <Lightbulb
                                    className="mt-0.5 h-4 w-4 shrink-0"
                                    style={{ color: 'var(--c1)' }}
                                  />
                                  <span>{gun.gunun_ipucu}</span>
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

            {/* =========================================================
                SEKME 3: POMODORO
               ========================================================= */}
            {aktifSekme === 'pomodoro' && (
              <PomodoroSekmesi
                aktifGorev={aktifGorev}
                siradakiGorevler={bekleyenGorevler}
                dersRengiAl={dersRengiAl}
                asama={pomoAsama}
                ayarlar={pomoAyarlari}
                kalanSn={pomoKalanSn}
                toplamSn={pomoToplamSn}
                calisiyor={pomoCalisiyor}
                odakSayaci={pomoOdakSayaci}
                pomoSayilari={pomoSayilari}
                onAsamaSec={pomoAsamaSec}
                onBaslatDuraklat={() => setPomoCalisiyor((c) => !c)}
                onSifirla={() => {
                  setPomoCalisiyor(false)
                  setPomoKalanSn(
                    asamaSuresiSn(
                      pomoAsama,
                      pomoAyarlari,
                      aktifGorev,
                      aktifGorevTamamlananSeans
                    )
                  )
                }}
                onAsamaAtla={() =>
                  pomoAsamaSec(pomoAsama === 'odak' ? 'kisa' : 'odak')
                }
                onGorevSec={(g) => goreveOdakla(g)}
                onGorevTamamla={(id, durum) => blokToggle(id, durum)}
                onAyarlaraGit={() => setAktifSekme('ayarlar')}
                onYeniPlanAc={() => setAktifSekme('yeni')}
              />
            )}

            {/* =========================================================
                SEKME 4: YENİ PLAN OLUŞTURMA FORMU
               ========================================================= */}
            {aktifSekme === 'yeni' && (
              <div className="mx-auto max-w-3xl">
                <div className="mb-4">
                  <h2
                    className="text-2xl font-bold tracking-tight"
                    style={{ color: 'var(--text)' }}
                  >
                    Yeni Plan
                  </h2>
                  <p className="mt-0.5 text-sm" style={{ color: 'var(--muted)' }}>
                    Sınavlarını ekle, gerisini yapay zekâ Pomodoro bloklarına dağıtsın.
                  </p>
                </div>

                <form
                  onSubmit={handlePlanOlustur}
                  className="au-card au-shine space-y-5 p-4 sm:p-6"
                >
                  {/* Plan Başlığı */}
                  <div>
                    <label
                      className="mb-1.5 block text-xs font-semibold"
                      style={{ color: 'var(--muted)' }}
                    >
                      Plan Başlığı <span className="opacity-70">(opsiyonel)</span>
                    </label>
                    <input
                      type="text"
                      maxLength={100}
                      placeholder="Örn: Final Haftası — Güz 2026"
                      value={planBasligi}
                      onChange={(e) => setPlanBasligi(e.target.value)}
                      className="au-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                  </div>

                  {/* Dinamik Ders Satırları */}
                  <div>
                    <div className="mb-2.5 flex items-center justify-between">
                      <label
                        className="text-xs font-semibold"
                        style={{ color: 'var(--muted)' }}
                      >
                        Dersler · Sınav Tarihi · Zorluk
                      </label>
                      <button
                        type="button"
                        onClick={dersEkle}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition hover:opacity-90"
                        style={{
                          borderColor: 'color-mix(in srgb, var(--c1) 32%, transparent)',
                          backgroundColor: 'color-mix(in srgb, var(--c1) 12%, transparent)',
                          color: 'var(--text)',
                        }}
                      >
                        <Plus className="h-3.5 w-3.5" style={{ color: 'var(--c1)' }} />
                        Ders Ekle
                      </button>
                    </div>

                    <div className="space-y-3">
                      {dersler.map((ders, index) => {
                        const renk = `var(--c${(index % 5) + 1})`
                        const altKonuAcik =
                          acikKonuIdleri.has(ders.id) || Boolean(ders.konular.trim())

                        return (
                          <div
                            key={ders.id}
                            className="rounded-xl border p-3.5"
                            style={{
                              borderColor: 'var(--line)',
                              borderLeft: `3px solid ${renk}`,
                              backgroundColor: 'var(--surface-subtle)',
                            }}
                          >
                            <div className="grid grid-cols-1 items-center gap-3 sm:grid-cols-12">
                              {/* Ders Adı */}
                              <div className="sm:col-span-5">
                                <input
                                  type="text"
                                  required
                                  placeholder={`Ders #${index + 1} (Örn: Algoritmalar)`}
                                  value={ders.ad}
                                  onChange={(e) =>
                                    dersGuncelle(ders.id, 'ad', e.target.value)
                                  }
                                  className="au-input w-full rounded-xl px-3 py-2 text-sm font-medium"
                                />
                              </div>

                              {/* Sınav Tarihi */}
                              <div className="sm:col-span-4">
                                <input
                                  type="date"
                                  required
                                  min={bugunIso}
                                  max={getFutureDate(365)}
                                  value={ders.sinav_tarihi}
                                  onChange={(e) =>
                                    dersGuncelle(ders.id, 'sinav_tarihi', e.target.value)
                                  }
                                  className="au-input w-full rounded-xl px-3 py-2 text-sm"
                                />
                              </div>

                              {/* Zorluk Seçici + Sil (Telefonlarda Rahat Dokunulan 32px Düğmeler) */}
                              <div className="flex items-center justify-between gap-2 sm:col-span-3 sm:justify-end">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className="mr-1 text-xs font-medium sm:hidden"
                                    style={{ color: 'var(--muted)' }}
                                  >
                                    Zorluk:
                                  </span>
                                  {[1, 2, 3, 4, 5].map((seviye) => {
                                    const dolu = seviye <= ders.zorluk
                                    return (
                                      <button
                                        key={seviye}
                                        type="button"
                                        onClick={() =>
                                          dersGuncelle(ders.id, 'zorluk', seviye)
                                        }
                                        aria-label={`Zorluk ${seviye}`}
                                        title={`Zorluk ${seviye}/5`}
                                        className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[11px] font-bold transition sm:h-5 sm:w-5 sm:text-[10px]"
                                        style={{
                                          border: `1.5px solid ${renk}`,
                                          backgroundColor: dolu ? renk : 'transparent',
                                          color: dolu ? '#ffffff' : 'var(--muted)',
                                        }}
                                      >
                                        <span className="sm:hidden">{seviye}</span>
                                      </button>
                                    )
                                  })}
                                </div>

                                {dersler.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => dersSil(ders.id)}
                                    aria-label="Dersi sil"
                                    title="Dersi sil"
                                    className="cursor-pointer rounded-lg p-2 transition hover:text-rose-500 sm:p-1.5"
                                    style={{ color: 'var(--muted)' }}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Açılır/Kapanır Opsiyonel Alt Konular */}
                            <div className="mt-2">
                              {!altKonuAcik ? (
                                <button
                                  type="button"
                                  onClick={() => altKonuAcKapat(ders.id)}
                                  className="cursor-pointer text-xs font-medium transition hover:underline"
                                  style={{ color: 'var(--muted)' }}
                                >
                                  + Alt konu belirt (opsiyonel)
                                </button>
                              ) : (
                                <input
                                  type="text"
                                  placeholder="Alt konular (Örn: Dinamik Programlama, Graf Algoritmaları)"
                                  value={ders.konular}
                                  onChange={(e) =>
                                    dersGuncelle(ders.id, 'konular', e.target.value)
                                  }
                                  className="au-input mt-1 w-full rounded-xl px-3 py-2 text-xs"
                                />
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>

                  {/* Günlük Çalışma Süresi */}
                  <div
                    className="rounded-xl border p-4"
                    style={{
                      borderColor: 'var(--line)',
                      backgroundColor: 'var(--surface-subtle)',
                    }}
                  >
                    <div className="mb-2 flex items-center justify-between text-xs">
                      <label
                        className="flex items-center gap-1.5 font-semibold"
                        style={{ color: 'var(--muted)' }}
                      >
                        <Clock className="h-3.5 w-3.5" style={{ color: 'var(--c1)' }} />
                        Günlük Çalışma Süresi
                      </label>
                      <span className="font-bold" style={{ color: 'var(--text)' }}>
                        {gunlukSaat} saat{' '}
                        <span className="font-normal" style={{ color: 'var(--muted)' }}>
                          (≈ {Math.round(gunlukSaat * 2)} Pomodoro)
                        </span>
                      </span>
                    </div>

                    <input
                      type="range"
                      min="1"
                      max="10"
                      step="0.5"
                      value={gunlukSaat}
                      onChange={(e) => setGunlukSaat(Number(e.target.value))}
                      className="au-range w-full"
                    />
                  </div>

                  {dersler.some((d) => d.sinav_tarihi > getFutureDate(14)) && (
                    <div
                      className="rounded-xl border px-3.5 py-2.5 text-xs"
                      style={{
                        backgroundColor: 'color-mix(in srgb, var(--c1) 11%, transparent)',
                        borderColor: 'color-mix(in srgb, var(--c1) 26%, transparent)',
                        color: 'var(--text)',
                      }}
                    >
                      Sınavlarına 14 günden fazla süre olduğu için en öncelikli{' '}
                      <strong>ilk 14 gün</strong> detaylı planlanacaktır.
                    </div>
                  )}

                  {hata && (
                    <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-medium text-rose-500">
                      {hata}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={yukleniyor || kredi === 0}
                    className="au-btn-primary flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-4 py-3.5 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-55"
                  >
                    {yukleniyor ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Planın Hazırlanıyor...
                      </>
                    ) : kredi === 0 ? (
                      "Haftalık Kredin Tükendi (Pazartesi 00:00'da Yenilenir)"
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4" />
                        Planı Oluştur
                      </>
                    )}
                  </button>
                </form>
              </div>
            )}

            {/* =========================================================
                SEKME 4: GEÇMİŞ PLANLARIM
               ========================================================= */}
            {aktifSekme === 'gecmis' && (
              <div className="mx-auto max-w-3xl space-y-4">
                <div>
                  <h2
                    className="text-2xl font-bold tracking-tight"
                    style={{ color: 'var(--text)' }}
                  >
                    Geçmiş Planlarım
                  </h2>
                  <p className="mt-0.5 text-sm" style={{ color: 'var(--muted)' }}>
                    Kaydedilmiş planlarını tek tıkla açabilir veya temizleyebilirsin.
                  </p>
                </div>

                {gecmisPlanlar.length === 0 ? (
                  <div className="au-card p-8 text-center">
                    <p className="text-sm" style={{ color: 'var(--muted)' }}>
                      Henüz kayıtlı bir planın yok.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {gecmisPlanlar.map((p) => {
                      const aktifPlanMi = plan?.id === p.id
                      return (
                        <div
                          key={p.id}
                          onClick={() => handlePlanSec(p.id)}
                          className="au-card flex cursor-pointer flex-wrap items-center justify-between gap-4 p-4 transition hover:opacity-95"
                          style={{
                            borderColor: aktifPlanMi
                              ? 'color-mix(in srgb, var(--c1) 45%, transparent)'
                              : 'var(--line)',
                          }}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <p
                                className="truncate text-sm font-bold"
                                style={{ color: 'var(--text)' }}
                              >
                                {p.baslik}
                              </p>
                              {aktifPlanMi && (
                                <span
                                  className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold"
                                  style={{
                                    backgroundColor:
                                      'color-mix(in srgb, var(--c1) 18%, transparent)',
                                    color: 'var(--text)',
                                  }}
                                >
                                  Aktif
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-xs" style={{ color: 'var(--muted)' }}>
                              {p.toplam_kalan_gun} gün · {p.gunluk_saat} saat/gün ·{' '}
                              {formatShortDateTime(p.created_at)}
                            </p>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                handlePlanSec(p.id)
                              }}
                              className="cursor-pointer rounded-xl border px-3.5 py-1.5 text-xs font-semibold"
                              style={{
                                borderColor: 'var(--line)',
                                backgroundColor: 'var(--surface-subtle)',
                                color: 'var(--text)',
                              }}
                            >
                              {aktifPlanMi ? 'Görüntüle' : 'Aç'}
                            </button>

                            <button
                              type="button"
                              onClick={(e) => handlePlanSil(e, p.id)}
                              aria-label="Planı sil"
                              title="Planı sil"
                              className="cursor-pointer rounded-xl border p-2 transition hover:text-rose-500"
                              style={{
                                borderColor: 'var(--line)',
                                color: 'var(--muted)',
                              }}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {/* =========================================================
                SEKME 6: AYARLAR
               ========================================================= */}
            {aktifSekme === 'ayarlar' && (
              <AyarlarSekmesi
                tema={tema}
                onTemaSec={setTema}
                paletId={paletId}
                onPaletSec={setPaletId}
                pomoAyarlari={pomoAyarlari}
                onPomoAyarGuncelle={pomoAyarGuncelle}
                onPomoAyarSifirla={pomoAyarlariniSifirla}
                onSesTesti={hafifZilCal}
                onSeansSayacSifirla={() => {
                  setPomoSayilari({})
                  setPomoOdakSayaci(0)
                  kisaBildirimGoster('Yerel seans sayaçları sıfırlandı.')
                }}
                email={session.user.email}
                kredi={kredi}
                onCikisYap={() => supabase.auth.signOut()}
              />
            )}
          </>
        )}
      </div>

      {/* Plan Üretilirken / Dengelenirken Canlı Adım Katmanı */}
      {(yukleniyor || dengeleniyor) && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm">
          <div
            className="au-card au-shine w-full max-w-sm p-6"
            style={{ backgroundColor: 'var(--surface-solid)' }}
          >
            <h3 className="mb-3.5 text-base font-bold" style={{ color: 'var(--text)' }}>
              {dengeleniyor ? 'Takvimin yeniden dengeleniyor…' : 'Planın hazırlanıyor…'}
            </h3>
            <div className="space-y-2.5">
              {URETIM_ADIMLARI.map((adim, idx) => {
                const tamam = idx < uretimAdimIndeksi
                const simdi = idx === uretimAdimIndeksi
                return (
                  <div
                    key={adim}
                    className="flex items-center gap-2.5 text-xs font-medium"
                    style={{
                      color: tamam || simdi ? 'var(--text)' : 'var(--muted)',
                    }}
                  >
                    <span
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border"
                      style={{
                        borderColor: tamam || simdi ? 'var(--c1)' : 'var(--line)',
                        backgroundColor: tamam ? 'var(--c1)' : 'transparent',
                        color: '#ffffff',
                      }}
                    >
                      {tamam ? (
                        <Check className="h-3 w-3 stroke-[2.5]" />
                      ) : simdi ? (
                        <Loader2
                          className="h-3 w-3 animate-spin"
                          style={{ color: 'var(--c1)' }}
                        />
                      ) : null}
                    </span>
                    <span>{adim}</span>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}

      {/* MOBİL ALT UYGULAMA MENÜSÜ (iOS / Android Alt Dock) */}
      <nav
        aria-label="Mobil alt menü"
        className="au-bottom-dock fixed inset-x-0 bottom-0 z-40 grid grid-cols-6 px-1 pt-1.5 md:hidden"
      >
        {MENULER.map(({ id, mobilEtiket, Ikon }) => {
          const aktif = aktifSekme === id
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                setHata('')
                setDengelemeUyarisi('')
                setAktifSekme(id)
              }}
              className="relative flex min-h-[52px] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl px-0.5 py-1 transition"
              style={{
                color: aktif ? 'var(--text)' : 'var(--muted)',
              }}
            >
              <span
                className="flex h-7 w-10 items-center justify-center rounded-full transition"
                style={{
                  backgroundColor: aktif
                    ? 'color-mix(in srgb, var(--c1) 18%, transparent)'
                    : 'transparent',
                }}
              >
                <Ikon
                  className="h-4 w-4"
                  style={{ color: aktif ? 'var(--c1)' : 'currentColor' }}
                />
              </span>
              <span className="max-w-full truncate text-[10px] leading-tight font-semibold">
                {mobilEtiket}
              </span>
              {id === 'pomodoro' && pomoCalisiyor && (
                <i
                  className="au-blink absolute top-1.5 right-3 h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: 'var(--c1)' }}
                />
              )}
            </button>
          )
        })}
      </nav>

      {/* Alt Bildirim Çubuğu (Toast) */}
      {bildirim && (
        <div
          role="status"
          className="fixed bottom-20 left-3 right-3 z-50 mx-auto max-w-sm rounded-xl px-4 py-2.5 text-center text-xs font-semibold shadow-xl md:right-auto md:bottom-6 md:left-1/2 md:w-auto md:-translate-x-1/2"
          style={{
            backgroundColor: 'var(--text)',
            color: 'var(--bg)',
          }}
        >
          {bildirim}
        </div>
      )}

      <TakvimIndirModal
        plan={plan}
        acik={icsModalAcik}
        onKapat={() => setIcsModalAcik(false)}
      />
    </div>
  )
}
