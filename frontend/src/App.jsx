import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
  X,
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
  okunakliDersMetinRengi,
  temayiUygula,
  turkceAnahtar,
} from './theme'
import { authUrlDonusunuOku, authUrlHatasiniTemizle } from './authYardimcilari'
import PomodoroKart, { PomodoroNoktalari } from './components/PomodoroKart'
import {
  CanliPomoIlerlemeCubugu,
  PomoSekmeBasligi,
  UstCubukPomoRozeti,
} from './components/PomoCanliParcalar'
import {
  VARSAYILAN_POMO_AYARLARI,
  asamaSuresiSn,
  bildirimIzniIste,
  pomoAyarlariniKaydet,
  pomoAyarlariniOku,
  pomodoroToplamHesapla,
  tarayiciBildirimiGonder,
} from './pomodoroUtils'
import {
  pomoBaslat,
  pomoBellekTemizle,
  pomoDuraklat,
  pomoGunlukSayaclariSifirla,
  pomoKullaniciYukle,
  pomoOdakTamamlaKaydet,
  pomoSifirla,
  pomoYapiGuncelle,
  usePomoYapisi,
} from './pomoSayacMotoru'

// Q13: İkincil ekranları ve .ics penceresini isteğe bağlı (lazy) paketlere böl
const AuthScreen = lazy(() => import('./components/AuthScreen'))
const SifreYenileEkrani = lazy(() => import('./components/SifreYenileEkrani'))
const PomodoroSekmesi = lazy(() => import('./components/PomodoroSekmesi'))
const AyarlarSekmesi = lazy(() => import('./components/AyarlarSekmesi'))
const TakvimIndirModal = lazy(() => import('./components/TakvimIndirModal'))

const API_BASE =
  import.meta.env.VITE_API_BASE ?? (import.meta.env.DEV ? 'http://localhost:8000' : '')

const MAKS_DERS_SAYISI = 12

// Supabase istemcisi URL'deki #error_code=... parametrelerini temizlemeden önce senkron oku.
// N1 Güvenliği: Şifre yenileme ekranı ASLA URL'deki ham #type=recovery ile açılmaz;
// yalnızca Supabase Auth sunucusunun kriptografik olarak doğruladığı PASSWORD_RECOVERY olayıyla açılır.
const ILK_AUTH_DONUSU = authUrlDonusunuOku()
let baslangicKurtarmaOlayiGeldi = false
supabase.auth.onAuthStateChange((event) => {
  if (event === 'PASSWORD_RECOVERY') {
    baslangicKurtarmaOlayiGeldi = true
  } else if (event === 'SIGNED_OUT') {
    baslangicKurtarmaOlayiGeldi = false
  }
})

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

// Tek paylaşımlı AudioContext (bellek sızıntısını önler)
let paylasilanAudioCtx = null

function hafifZilCal() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext
    if (!AudioCtx) return
    if (!paylasilanAudioCtx || paylasilanAudioCtx.state === 'closed') {
      paylasilanAudioCtx = new AudioCtx()
    }
    if (paylasilanAudioCtx.state === 'suspended') {
      paylasilanAudioCtx.resume().catch(() => {})
    }
    const now = paylasilanAudioCtx.currentTime
    const osc = paylasilanAudioCtx.createOscillator()
    const gain = paylasilanAudioCtx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(660, now)
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.18)
    gain.gain.setValueAtTime(0.08, now)
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.55)
    osc.connect(gain)
    gain.connect(paylasilanAudioCtx.destination)
    osc.start(now)
    osc.stop(now + 0.55)
  } catch {
    // Ses izni yoksa sessiz devam et
  }
}

function istekAnahtariUret() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

// Sunucuyla aynı Türkiye (Europe/Istanbul) takvim gününü kullanır
function istanbulBugunIso() {
  try {
    const parcalar = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Istanbul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date())
    const y = parcalar.find((p) => p.type === 'year')?.value
    const m = parcalar.find((p) => p.type === 'month')?.value
    const d = parcalar.find((p) => p.type === 'day')?.value
    if (y && m && d) return `${y}-${m}-${d}`
  } catch {
    // Tarayıcı timeZone desteklemezse yerel tarihe düş
  }
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`
}

function getFutureDate(daysAhead) {
  const [y, m, day] = istanbulBugunIso().split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, day + daysAhead))
  return dt.toISOString().slice(0, 10)
}

function gunFarkiHesapla(hedefIso, bugunIso) {
  const h = new Date(`${hedefIso}T00:00:00Z`)
  const b = new Date(`${bugunIso}T00:00:00Z`)
  return Math.round((h - b) / 86400000)
}

function varsayilanYeniDersler() {
  return [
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
  ]
}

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

function gecerliPlanYanitiMi(veri) {
  return Boolean(
    veri &&
      typeof veri === 'object' &&
      typeof veri.id === 'string' &&
      Array.isArray(veri.gunluk_plan) &&
      veri.gunluk_plan.every((g) => g && Array.isArray(g.calisma_bloklari))
  )
}

function hataMesajiniTurkcelestir(err, yedekMesaj = 'İşlem sırasında bir hata oluştu.') {
  const ham = String(err?.message || '').trim()
  if (!ham) return yedekMesaj
  const kucuk = ham.toLowerCase()
  if (
    kucuk.includes('failed to fetch') ||
    kucuk.includes('networkerror') ||
    kucuk.includes('load failed') ||
    kucuk.includes('fetch')
  ) {
    return 'İnternet bağlantısı koptu veya sunucuya ulaşılamadı. Lütfen bağlantını kontrol edip tekrar dene.'
  }
  return ham
}

function dersListesiniDogrula(gecerliDersler, bugunIso) {
  if (gecerliDersler.length === 0) {
    return 'Lütfen en az bir ders adı ve sınav tarihi gir.'
  }
  if (gecerliDersler.length > MAKS_DERS_SAYISI) {
    return `Tek bir planda en fazla ${MAKS_DERS_SAYISI} ders ekleyebilirsin.`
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

  const kayitliDersler = (plan?.dersler || []).filter((d) => (d.sinav_tarihi || '') >= bugunIso)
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

function birlesikTakvimGunleriUret(plan) {
  if (!plan?.gunluk_plan) return []
  const harita = new Map()
  plan.gunluk_plan.forEach((g) => {
    harita.set(g.tarih, g)
  })

  // Çalışma bloğu olmasa bile sınav günlerinin takvimde görünmesini sağla
  const ilkTarih = plan.gunluk_plan[0]?.tarih || ''
  const sonTarih = plan.gunluk_plan[plan.gunluk_plan.length - 1]?.tarih || ''
  ;(plan.dersler || []).forEach((d) => {
    if (!d?.sinav_tarihi || harita.has(d.sinav_tarihi)) return
    if (ilkTarih && d.sinav_tarihi < ilkTarih) return
    if (sonTarih && gunFarkiHesapla(d.sinav_tarihi, sonTarih) > 7) return
    harita.set(d.sinav_tarihi, {
      tarih: d.sinav_tarihi,
      calisma_bloklari: [],
      gunun_ipucu: '',
    })
  })

  return Array.from(harita.values()).sort((a, b) => a.tarih.localeCompare(b.tarih))
}

function bugunHaftaIndeksiBul(plan, bugunIso) {
  const gunler = birlesikTakvimGunleriUret(plan)
  if (gunler.length <= 7) return 0
  const idx = gunler.findIndex((g) => g.tarih >= bugunIso)
  return idx >= 0 ? Math.floor(idx / 7) : 0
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

function pomoKayitAnahtari(userId) {
  return `sinav_pomo_sayilari_v2_${userId || 'anonim'}`
}

function kayitliPomoSayilariniOku(userId) {
  if (!userId) return {}
  try {
    const ham = localStorage.getItem(pomoKayitAnahtari(userId))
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
  // Yalnızca Supabase'in doğruladığı PASSWORD_RECOVERY olayı geldiğinde açılır (N1)
  const [sifreYenilemeModu, setSifreYenilemeModu] = useState(
    () => baslangicKurtarmaOlayiGeldi
  )
  const [authUrlHatasi] = useState(ILK_AUTH_DONUSU.hata)

  // YENİ PLAN sekmesine özel bağımsız form durumları (aktif planı etkilemez!)
  const [planBasligi, setPlanBasligi] = useState('')
  const [dersler, setDersler] = useState(varsayilanYeniDersler)
  const [acikKonuIdleri, setAcikKonuIdleri] = useState(() => new Set([1, 2]))
  const [gunlukSaat, setGunlukSaat] = useState(4)

  // AKTİF PLAN yeniden dengeleme ayarları (Yeni Plan formundan tamamen ayrıdır)
  const [dengeDersler, setDengeDersler] = useState([])
  const [dengeGunlukSaat, setDengeGunlukSaat] = useState(4)

  // Aktif plan ve geçmiş planlar
  const [plan, setPlan] = useState(null)
  const [gecmisPlanlar, setGecmisPlanlar] = useState([])
  const [planAciliyor, setPlanAciliyor] = useState(false)
  const [yuklenenUserId, setYuklenenUserId] = useState(null)
  const [veriYuklemeHatasi, setVeriYuklemeHatasi] = useState('')
  const [silOnayPlanId, setSilOnayPlanId] = useState(null)

  // Yükleme, bildirim ve hata durumları
  const [yukleniyor, setYukleniyor] = useState(false)
  const [uretimAdimIndeksi, setUretimAdimIndeksi] = useState(0)
  const [dengeleniyor, setDengeleniyor] = useState(false)
  const [icsModalAcik, setIcsModalAcik] = useState(false)
  const [krediBilgiAcik, setKrediBilgiAcik] = useState(false)
  const [hata, setHata] = useState('')
  const [dengelemeUyarisi, setDengelemeUyarisi] = useState('')
  const [dengeYarindanOnerisi, setDengeYarindanOnerisi] = useState(false)
  const [sigmayanKonular, setSigmayanKonular] = useState([])
  const [bildirim, setBildirim] = useState('')
  const [sunucuDurumu, setSunucuDurumu] = useState({
    kontrolEdildi: false,
    bagli: true,
    hazir: true,
  })

  // Takvime bağlı Pomodoro durumu ve ayarları (saniyelik geri sayım izole motorda tutulur — Q12 & O8)
  const [pomoAyarlari, setPomoAyarlari] = useState(pomoAyarlariniOku)
  const [pomoSayilari, setPomoSayilari] = useState({})
  const pomoYapisi = usePomoYapisi()
  const {
    calisiyor: pomoCalisiyor,
    duraklatildiSn: pomoDuraklatildiSn,
    asama: pomoAsama,
    aktifPlanId,
    aktifGorevId,
    odakSayaci: pomoOdakSayaci,
    toplamOdakDk,
    suresiDoldu: pomoSuresiDoldu,
    bitenSeansSn: pomoBitenSeansSn,
    bitenGunIso: pomoBitenGunIso,
  } = pomoYapisi

  const bildirimZamanlayiciRef = useRef(null)
  const paletMenuRef = useRef(null)
  const olusturIstekAnahtariRef = useRef(null)
  const dengeleIstekAnahtariRef = useRef(null)

  const bugunIso = istanbulBugunIso()
  const aktifUserId = session?.user?.id || null
  const ilkVeriYukleniyor =
    Boolean(aktifUserId) && yuklenenUserId !== aktifUserId && !veriYuklemeHatasi

  const icsModalKapat = useCallback(() => {
    setIcsModalAcik(false)
  }, [])

  const kisaBildirimGoster = useCallback((mesaj) => {
    setBildirim(mesaj)
    if (bildirimZamanlayiciRef.current) {
      clearTimeout(bildirimZamanlayiciRef.current)
    }
    bildirimZamanlayiciRef.current = setTimeout(() => {
      setBildirim('')
    }, 3200)
  }, [])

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

  // Tema ve renk paletini DOM'a uygula
  useEffect(() => {
    temayiUygula(tema, paletId)
  }, [tema, paletId])

  // Pomodoro ayarlarını tarayıcıda sakla
  useEffect(() => {
    pomoAyarlariniKaydet(pomoAyarlari)
  }, [pomoAyarlari])

  // Pomodoro sayılarını kullanıcıya özel anahtarla tarayıcıda sakla
  useEffect(() => {
    if (!aktifUserId) return
    try {
      localStorage.setItem(pomoKayitAnahtari(aktifUserId), JSON.stringify(pomoSayilari))
    } catch {
      // yoksay
    }
  }, [aktifUserId, pomoSayilari])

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

  const dengeFormunuPlanaSenkronla = useCallback((detay) => {
    if (detay?.dersler?.length > 0) {
      setDengeDersler(
        detay.dersler.map((d, i) => ({
          id: Date.now() + i,
          ad: d.ad || '',
          sinav_tarihi: d.sinav_tarihi || getFutureDate(7),
          zorluk: Number(d.zorluk) || 3,
          konular: d.konular || '',
        }))
      )
    }
    if (detay?.gunluk_saat) {
      setDengeGunlukSaat(Number(detay.gunluk_saat))
    }
  }, [])

  // Supabase oturum durumunu dinle; çıkışta tüm kullanıcı durumunu sıfırla
  useEffect(() => {
    authUrlHatasiniTemizle()
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      if (baslangicKurtarmaOlayiGeldi) {
        setSifreYenilemeModu(true)
      }
      if (data.session?.user?.id) {
        setPomoSayilari(kayitliPomoSayilariniOku(data.session.user.id))
        pomoKullaniciYukle(data.session.user.id, istanbulBugunIso())
      }
      setOturumKontrolEdiliyor(false)
    })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession)
      if (event === 'PASSWORD_RECOVERY') {
        setSifreYenilemeModu(true)
      }
      if (nextSession?.user?.id) {
        setPomoSayilari(kayitliPomoSayilariniOku(nextSession.user.id))
        pomoKullaniciYukle(nextSession.user.id, istanbulBugunIso())
      } else {
        setSifreYenilemeModu(false)
        pomoBellekTemizle()
        // Çıkış yapıldığında hiçbir kişisel veri yeni kullanıcıya sızmamalı
        setKredi(null)
        setPlan(null)
        setGecmisPlanlar([])
        setPlanBasligi('')
        setDersler(varsayilanYeniDersler())
        setAcikKonuIdleri(new Set([1, 2]))
        setGunlukSaat(4)
        setDengeDersler([])
        setDengeGunlukSaat(4)
        setPomoSayilari({})
        setSilOnayPlanId(null)
        setHata('')
        setDengelemeUyarisi('')
        setDengeYarindanOnerisi(false)
        setSigmayanKonular([])
        setYuklenenUserId(null)
        setVeriYuklemeHatasi('')
        setAktifSekme('bugun')
        olusturIstekAnahtariRef.current = null
        dengeleIstekAnahtariRef.current = null
      }
    })

    return () => subscription.unsubscribe()
  }, [])

  // Giriş yapan kullanıcının kredisini ve geçmiş planlarını veritabanından yükle
  const kullaniciVerileriniYukle = useCallback(
    async (userId, sekmeAyarla = false) => {
      if (!userId) return
      try {
        const [{ data: profil, error: profilHata }, liste] = await Promise.all([
          supabase.from('profiller').select('kredi').eq('id', userId).single(),
          planlariListele(userId),
        ])

        if (profilHata) throw profilHata
        setVeriYuklemeHatasi('')
        if (profil) setKredi(profil.kredi)
        setGecmisPlanlar(liste)

        if (liste.length > 0) {
          const sonPlan = await planDetayGetir(liste[0].id)
          if (gecerliPlanYanitiMi(sonPlan)) {
            setPlan(sonPlan)
            dengeFormunuPlanaSenkronla(sonPlan)
            setHaftaSayfasi(bugunHaftaIndeksiBul(sonPlan, istanbulBugunIso()))
          }
          if (sekmeAyarla) setAktifSekme('bugun')
        } else if (sekmeAyarla) {
          setAktifSekme('yeni')
        }
      } catch (err) {
        console.error('Kullanıcı verileri yüklenemedi:', err)
        setVeriYuklemeHatasi(
          hataMesajiniTurkcelestir(
            err,
            'Kayıtlı planların yüklenirken bir bağlantı sorunu oluştu.'
          )
        )
      } finally {
        setYuklenenUserId(userId)
      }
    },
    [dengeFormunuPlanaSenkronla]
  )

  useEffect(() => {
    if (!aktifUserId) return undefined
    let iptal = false
    Promise.resolve().then(() => {
      if (!iptal) {
        kullaniciVerileriniYukle(aktifUserId, true)
      }
    })
    return () => {
      iptal = true
    }
  }, [aktifUserId, kullaniciVerileriniYukle])

  // Backend sağlık durumunu kontrol et
  useEffect(() => {
    fetch(`${API_BASE}/api/health`)
      .then((res) => res.json())
      .then((data) => {
        const hazir =
          data.hazir !== undefined
            ? Boolean(data.hazir)
            : Boolean(data.api_key_hazir && data.supabase_secret_hazir)
        setSunucuDurumu({
          kontrolEdildi: true,
          bagli: true,
          hazir,
        })
      })
      .catch(() => {
        setSunucuDurumu({
          kontrolEdildi: true,
          bagli: false,
          hazir: false,
        })
      })
  }, [])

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

  // Aktif Pomodoro görevini belirle (N2: sayaç başka bir plana ait göreve kilitliyse açık plandaki başka bloğa ASLA düşme)
  const aktifGorev = useMemo(() => {
    if (tumGorevler.length === 0) return null
    const sayacKilitli = pomoCalisiyor || pomoDuraklatildiSn !== null || pomoSuresiDoldu
    const planUyusuyor = !aktifPlanId || plan?.id === aktifPlanId

    if (aktifGorevId) {
      if (planUyusuyor) {
        const secili = tumGorevler.find((g) => g.id === aktifGorevId && !g.tamamlandi)
        if (secili) return secili
      }
      if (sayacKilitli) {
        return null
      }
    } else if (sayacKilitli && aktifPlanId && !planUyusuyor) {
      return null
    }

    const bugununIlki = tumGorevler.find((g) => g.tarih === bugunIso && !g.tamamlandi)
    if (bugununIlki) return bugununIlki

    return tumGorevler.find((g) => !g.tamamlandi) || null
  }, [
    tumGorevler,
    plan?.id,
    aktifPlanId,
    aktifGorevId,
    pomoCalisiyor,
    pomoDuraklatildiSn,
    pomoSuresiDoldu,
    bugunIso,
  ])

  const aktifGorevTamamlananSeans = aktifGorev ? pomoSayilari[aktifGorev.id] || 0 : 0
  const pomoToplamSn = asamaSuresiSn(
    pomoAsama,
    pomoAyarlari,
    aktifGorev,
    aktifGorevTamamlananSeans
  )

  // Ders -> Aurora v2 renk değişkeni eşleştirmesi
  const dersRengiAl = useMemo(
    () => dersRenkHaritasiOlustur(plan?.dersler || dersler, plan?.gunluk_plan || []),
    [plan, dersler]
  )

  // Tik atıldığında anında arayüzü güncelle ve Supabase'e kaydet
  const blokToggle = useCallback(
    async (gorevId, mevcutDurum, sayaciKorunsun = false) => {
      setDengelemeUyarisi('')
      setDengeYarindanOnerisi(false)
      setHata('')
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

      // O an çalışmakta/seçili olan bloğa elle tik atılırsa sayacı kesin olarak durdur (sıradaki bloğa süre aktarma!)
      if (!sayaciKorunsun && yeniDurum && (gorevId === aktifGorevId || gorevId === aktifGorev?.id)) {
        pomoSifirla({ asama: 'odak', aktifPlanId: null, aktifGorevId: null })
      }

      try {
        await gorevDurumGuncelle(gorevId, yeniDurum)
      } catch (err) {
        durumUygula(mevcutDurum)
        setHata(
          'Görev durumu kaydedilemedi: ' +
            hataMesajiniTurkcelestir(err, 'Veritabanı bağlantısı başarısız.')
        )
      }
    },
    [aktifGorevId, aktifGorev?.id]
  )

  // Pomodoro aşama tamamlama döngüsü (geri sayım izole pomoSayacMotoru içinde çalışır)
  const pomoDurumRef = useRef({})
  useEffect(() => {
    pomoDurumRef.current = {
      pomoAsama,
      pomoAyarlari,
      planId: plan?.id || null,
      tumGorevler,
      aktifPlanId,
      aktifGorevId,
      pomoToplamSn,
      pomoBitenSeansSn,
      pomoBitenGunIso,
      bugunIso,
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
      planId,
      tumGorevler: gorevListesi,
      aktifPlanId: kayitliPlanId,
      aktifGorevId: kayitliGorevId,
      pomoToplamSn: varsayilanSeansSn,
      pomoBitenSeansSn: kaydedilenSeansSn,
      pomoBitenGunIso: bitenGunIso,
      bugunIso: guncelBugunIso,
      pomoSayilari: sayilar,
      pomoOdakSayaci: odakSayaci,
      blokToggle: toggleFn,
      kisaBildirimGoster: bildirimFn,
    } = pomoDurumRef.current

    const gecmisGundeBitti = Boolean(bitenGunIso && bitenGunIso !== guncelBugunIso)
    if (ayarlar.sesAcik && !gecmisGundeBitti) {
      hafifZilCal()
    }

    if (asama === 'odak') {
      const yeniOdakSayaci = odakSayaci + 1
      const uzunMolaZamani = yeniOdakSayaci % ayarlar.uzunMolaAraligi === 0
      const bitenSn = kaydedilenSeansSn || varsayilanSeansSn || ayarlar.odakDk * 60
      const kazanilanDk = Math.max(1, Math.round(bitenSn / 60))
      const molaDk = uzunMolaZamani ? ayarlar.uzunMolaDk : ayarlar.kisaMolaDk

      // N2: Yalnızca sayaç başlatılırken kaydedilen plan ve görev şu an açık planda birebir mevcutsa işaretle!
      const eslesenGorev =
        kayitliGorevId && (!kayitliPlanId || planId === kayitliPlanId)
          ? gorevListesi.find((g) => g.id === kayitliGorevId) || null
          : null

      let sonrakiAktifPlanId = eslesenGorev ? planId : null
      let sonrakiAktifId = eslesenGorev ? eslesenGorev.id : null
      let bildirimMetni = 'Odak süresi tamamlandı! Mola zamanı.'

      if (eslesenGorev) {
        const toplamPomo = pomodoroToplamHesapla(eslesenGorev.sure_dk, ayarlar.odakDk)
        const yeniTamamlanan = (sayilar[eslesenGorev.id] || 0) + 1
        setPomoSayilari((prev) => ({ ...prev, [eslesenGorev.id]: yeniTamamlanan }))

        if (
          ayarlar.otomatikTamamla &&
          yeniTamamlanan >= toplamPomo &&
          !eslesenGorev.tamamlandi
        ) {
          sonrakiAktifPlanId = null
          sonrakiAktifId = null
          toggleFn(eslesenGorev.id, false, true)
          bildirimMetni = `✓ "${eslesenGorev.konu}" tamamlandı ve takvimde işaretlendi! Şimdi ${molaDk} dk mola.`
        } else {
          bildirimMetni = `Odak tamamlandı! Şimdi ${uzunMolaZamani ? `${molaDk} dk uzun` : `${molaDk} dk kısa`} mola zamanı.`
        }
      }

      if (!gecmisGundeBitti) {
        bildirimFn(bildirimMetni)
        if (ayarlar.bildirimAcik) {
          tarayiciBildirimiGonder('Odak Seansı Tamamlandı', bildirimMetni)
        }
      }

      const sonrakiAsama = uzunMolaZamani ? 'uzun' : 'kisa'
      const molaSn = asamaSuresiSn(sonrakiAsama, ayarlar)
      pomoOdakTamamlaKaydet({
        kazanilanDk,
        hedefGunIso: bitenGunIso || guncelBugunIso,
        yeniOdakSayaci,
        sonrakiAsama,
        sonrakiAktifPlanId,
        sonrakiAktifGorevId: sonrakiAktifId,
        otomatikMola: ayarlar.otomatikMola,
        molaSn,
      })
    } else {
      pomoSifirla({ asama: 'odak' })
      if (!gecmisGundeBitti) {
        const molaMesaji = 'Mola bitti! Sıradaki odak seansına hazırsın.'
        bildirimFn(molaMesaji)
        if (ayarlar.bildirimAcik) {
          tarayiciBildirimiGonder('Mola Sona Erdi', molaMesaji)
        }
      }
    }
  }, [])

  // İzole sayaç süresi dolduğunda (veya yenileme sırasında dolmuşsa plan yüklendikten hemen sonra) aşamayı tamamla
  useEffect(() => {
    if (!pomoSuresiDoldu || ilkVeriYukleniyor) return
    asamaTamamla()
  }, [pomoSuresiDoldu, ilkVeriYukleniyor, asamaTamamla])

  const pomoBaslatDuraklat = () => {
    if (pomoCalisiyor) {
      pomoDuraklat()
      return
    }
    if (pomoAyarlari.bildirimAcik) {
      bildirimIzniIste()
    }
    const sabitPlanId = aktifGorev ? plan?.id || null : aktifPlanId
    const sabitGorevId = aktifGorev ? aktifGorev.id : aktifGorevId
    const baslangicSn = pomoDuraklatildiSn !== null ? pomoDuraklatildiSn : pomoToplamSn
    pomoBaslat({
      sureSn: baslangicSn,
      asama: pomoAsama,
      aktifPlanId: sabitPlanId,
      aktifGorevId: sabitGorevId,
    })
  }

  const pomoSayaciSifirla = () => {
    pomoSifirla({ aktifPlanId: null, aktifGorevId: null })
  }

  const pomoAsamaSec = (yeniAsama) => {
    pomoSifirla({ asama: yeniAsama })
  }

  const pomoAsamaAtla = () => {
    if (pomoAsama === 'odak') {
      const yeniSayac = pomoOdakSayaci + 1
      const uzunSira = yeniSayac % pomoAyarlari.uzunMolaAraligi === 0
      pomoSifirla({
        asama: uzunSira ? 'uzun' : 'kisa',
        odakSayaci: yeniSayac,
      })
    } else {
      pomoSifirla({ asama: 'odak' })
    }
  }

  const goreveOdakla = (gorev) => {
    if (pomoAyarlari.bildirimAcik) {
      bildirimIzniIste()
    }
    const oncekiSeans = pomoSayilari[gorev.id] || 0
    const hedefSn = asamaSuresiSn('odak', pomoAyarlari, gorev, oncekiSeans)
    pomoBaslat({
      sureSn: hedefSn,
      asama: 'odak',
      aktifPlanId: plan?.id || null,
      aktifGorevId: gorev.id,
    })
    kisaBildirimGoster(`▶ "${gorev.konu}" için Pomodoro başlatıldı`)
  }

  const pomoAyarGuncelle = (alan, deger) => {
    const guncel = { ...pomoAyarlari, [alan]: deger }
    setPomoAyarlari(guncel)
    if (!pomoCalisiyor && pomoDuraklatildiSn !== null) {
      pomoYapiGuncelle({ duraklatildiSn: null })
    }
  }

  const pomoAyarlariniSifirla = () => {
    setPomoAyarlari({ ...VARSAYILAN_POMO_AYARLARI })
    if (!pomoCalisiyor && pomoDuraklatildiSn !== null) {
      pomoYapiGuncelle({ duraklatildiSn: null })
    }
    kisaBildirimGoster('Pomodoro ayarları varsayılana döndürüldü.')
  }

  // Yeni Plan form yardımcıları
  const dersEkle = () => {
    if (dersler.length >= MAKS_DERS_SAYISI) {
      setHata(`Tek bir planda en fazla ${MAKS_DERS_SAYISI} ders ekleyebilirsin.`)
      return
    }
    olusturIstekAnahtariRef.current = null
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
    olusturIstekAnahtariRef.current = null
    setDersler((prev) => prev.filter((d) => d.id !== id))
  }

  const dersGuncelle = (id, alan, deger) => {
    olusturIstekAnahtariRef.current = null
    setDersler((prev) => prev.map((d) => (d.id === id ? { ...d, [alan]: deger } : d)))
  }

  const dengeDersGuncelle = (id, alan, deger) => {
    dengeleIstekAnahtariRef.current = null
    setDengelemeUyarisi('')
    setDengeYarindanOnerisi(false)
    setDengeDersler((prev) => prev.map((d) => (d.id === id ? { ...d, [alan]: deger } : d)))
  }

  const altKonuAcKapat = (id) => {
    setAcikKonuIdleri((prev) => {
      const yeni = new Set(prev)
      if (yeni.has(id)) yeni.delete(id)
      else yeni.add(id)
      return yeni
    })
  }

  const handlePlanSec = async (planId) => {
    if (plan?.id === planId) {
      setAktifSekme('bugun')
      return
    }
    setHata('')
    setDengelemeUyarisi('')
    setDengeYarindanOnerisi(false)
    setSigmayanKonular([])
    setPlanAciliyor(true)
    try {
      const detay = await planDetayGetir(planId)
      if (!gecerliPlanYanitiMi(detay)) {
        throw new Error('Plan verisi okunamadı.')
      }
      setPlan(detay)
      dengeFormunuPlanaSenkronla(detay)
      setSeciliGunTarihi('')
      setHaftaSayfasi(bugunHaftaIndeksiBul(detay, bugunIso))
      pomoSifirla({ asama: 'odak', aktifPlanId: null, aktifGorevId: null })
      setAktifSekme('bugun')
    } catch (err) {
      setHata('Plan yüklenirken bir hata oluştu: ' + hataMesajiniTurkcelestir(err))
    } finally {
      setPlanAciliyor(false)
    }
  }

  const handlePlanSil = async (e, planId) => {
    e.stopPropagation()
    setHata('')
    setSilOnayPlanId(null)
    try {
      await planiSil(planId)
      const yeniListe = gecmisPlanlar.filter((p) => p.id !== planId)
      setGecmisPlanlar(yeniListe)

      if (plan?.id === planId) {
        pomoSifirla({ asama: 'odak', aktifPlanId: null, aktifGorevId: null })
        if (yeniListe.length > 0) {
          const sonraki = await planDetayGetir(yeniListe[0].id)
          if (gecerliPlanYanitiMi(sonraki)) {
            setPlan(sonraki)
            dengeFormunuPlanaSenkronla(sonraki)
            setHaftaSayfasi(bugunHaftaIndeksiBul(sonraki, bugunIso))
          }
        } else {
          setPlan(null)
          setDengeDersler([])
        }
      }
      kisaBildirimGoster('Plan silindi.')
    } catch (err) {
      setHata('Plan silinemedi: ' + hataMesajiniTurkcelestir(err))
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

    if (!olusturIstekAnahtariRef.current) {
      olusturIstekAnahtariRef.current = istekAnahtariUret()
    }
    const istekAnahtari = olusturIstekAnahtariRef.current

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
          'X-Idempotency-Key': istekAnahtari,
        },
        body: JSON.stringify({
          baslik: planBasligi.trim(),
          dersler: gecerliDersler,
          gunluk_saat: Number(gunlukSaat),
        }),
      })

      const data = await guvenliJsonOku(response)
      if (!response.ok) {
        // 429 ("zaten hazırlanan bir planın var") veya 504 zaman aşımında anahtarı koru ki sonraki deneme çift kredi harcamasın (O4)
        if (response.status !== 429 && response.status !== 504) {
          olusturIstekAnahtariRef.current = null
        }
        throw new Error(data.detail || 'Plan oluşturulurken bir hata oluştu.')
      }
      if (!gecerliPlanYanitiMi(data)) {
        olusturIstekAnahtariRef.current = null
        throw new Error('Sunucudan geçersiz plan verisi döndü. Lütfen tekrar dene.')
      }

      olusturIstekAnahtariRef.current = null
      setSigmayanKonular([])
      if (typeof data.kalan_kredi === 'number') {
        setKredi(data.kalan_kredi)
      }

      setPlan(data)
      dengeFormunuPlanaSenkronla(data)
      setSeciliGunTarihi('')
      setHaftaSayfasi(bugunHaftaIndeksiBul(data, bugunIso))
      setPlanBasligi('')
      pomoSifirla({ asama: 'odak', aktifPlanId: null, aktifGorevId: null })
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
      setAktifSekme('bugun')
      kisaBildirimGoster('Çalışma takvimin hazır!')
    } catch (err) {
      setHata(hataMesajiniTurkcelestir(err, 'Sunucuya bağlanılamadı.'))
      // Ağ kopması yanıt yoldayken olduysa güncel plan/kredi durumunu yenile
      if (aktifUserId) {
        kullaniciVerileriniYukle(aktifUserId, false).catch(() => {})
      }
    } finally {
      setYukleniyor(false)
    }
  }

  const handleYenidenDengele = async ({ yarindanBasla = false } = {}) => {
    if (!plan) return
    setHata('')
    setDengelemeUyarisi('')
    setDengeYarindanOnerisi(false)
    setSigmayanKonular([])

    const kaynakDersler = dengeDersler.length > 0 ? dengeDersler : plan.dersler || []
    const gecerliDersler = kaynakDersler
      .filter((d) => (d.ad || '').trim() && d.sinav_tarihi)
      .map(({ ad, sinav_tarihi, zorluk, konular }) => ({
        ad: ad.trim(),
        sinav_tarihi,
        zorluk: Number(zorluk) || 3,
        konular: (konular || '').trim(),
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

    const aktifDersKumesi = new Set(aktifDersler.map((d) => turkceAnahtar(d.ad)))
    const eksikKonular = []
    const tamamlananKonular = []
    let tamamlananSayisi = 0
    let bugunTamamlananDk = 0

    plan.gunluk_plan.forEach((gun) => {
      gun.calisma_bloklari.forEach((blok) => {
        if (blok.tamamlandi) {
          tamamlananSayisi += 1
          if (gun.tarih === bugunIso) {
            bugunTamamlananDk += Number(blok.sure_dk) || 0
          }
        }
        if (!aktifDersKumesi.has(turkceAnahtar(blok.ders))) return
        const satir = `${blok.ders}: ${blok.konu} (${blok.sure_dk} dk)`
        if (blok.tamamlandi) {
          tamamlananKonular.push(satir)
        } else {
          eksikKonular.push(satir)
        }
      })
    })

    if (eksikKonular.length === 0) {
      setDengelemeUyarisi(
        'Harika! Aktif sınavlarına ait tüm çalışma bloklarını zaten tamamladın; yeniden dengelenecek eksik konu kalmadı.'
      )
      return
    }

    const degisiklikVar =
      yarindanBasla ||
      planDegisiklikKontrolu({
        plan,
        aktifDersler,
        gunlukSaat: dengeGunlukSaat,
        tamamlananSayisi,
        bugunIso,
      })

    if (!degisiklikVar) {
      setDengelemeUyarisi('Takvimde henüz hiçbir değişiklik yok.')
      const enYakinSinav = aktifDersler.reduce(
        (min, d) => (d.sinav_tarihi < min ? d.sinav_tarihi : min),
        aktifDersler[0].sinav_tarihi
      )
      if (plan.gunluk_plan[0]?.tarih === bugunIso && enYakinSinav > bugunIso) {
        setDengeYarindanOnerisi(true)
      }
      return
    }

    if (!dengeleIstekAnahtariRef.current) {
      dengeleIstekAnahtariRef.current = istekAnahtariUret()
    }
    const istekAnahtari = dengeleIstekAnahtariRef.current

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
          'X-Idempotency-Key': istekAnahtari,
        },
        body: JSON.stringify({
          plan_id: plan.id,
          baslik: `${kokBaslik} (Dengelenmiş)`,
          dersler: aktifDersler,
          gunluk_saat: Number(dengeGunlukSaat),
          tamamlanmayan_konular: eksikKonular.slice(0, 600),
          tamamlanan_konular: tamamlananKonular.slice(0, 600),
          bugun_tamamlanan_dk: bugunTamamlananDk,
          baslangic_yarindan: Boolean(yarindanBasla),
          not_aciklama: yarindanBasla
            ? 'Bugün hiç çalışamadım; tüm kalan programı yarından başlayarak sınavlara kadar dengeli dağıt.'
            : 'Planlanan bazı blokları yetiştiremedim, tamamlananları koruyarak kalanları dengeli şekilde yeniden dağıt.',
        }),
      })

      const data = await guvenliJsonOku(response)
      if (!response.ok) {
        if (response.status !== 429 && response.status !== 504) {
          dengeleIstekAnahtariRef.current = null
        }
        throw new Error(data.detail || 'Yeniden dengeleme başarısız oldu.')
      }
      if (!gecerliPlanYanitiMi(data)) {
        dengeleIstekAnahtariRef.current = null
        throw new Error('Sunucudan geçersiz plan verisi döndü. Lütfen tekrar dene.')
      }

      dengeleIstekAnahtariRef.current = null
      if (typeof data.kalan_kredi === 'number') {
        setKredi(data.kalan_kredi)
      }

      const aciktaKalanlar = Array.isArray(data.sigmayan_konular) ? data.sigmayan_konular : []
      setSigmayanKonular(aciktaKalanlar)

      setPlan(data)
      dengeFormunuPlanaSenkronla(data)
      setSeciliGunTarihi('')
      setHaftaSayfasi(bugunHaftaIndeksiBul(data, bugunIso))
      setDuzenlemeAcik(false)
      pomoSifirla({ asama: 'odak', aktifPlanId: null, aktifGorevId: null })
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
      kisaBildirimGoster('Takvim kalan günlere göre yeniden dengelendi!')
    } catch (err) {
      setDengelemeUyarisi(hataMesajiniTurkcelestir(err, 'Sunucuya bağlanılamadı.'))
      if (aktifUserId) {
        kullaniciVerileriniYukle(aktifUserId, false).catch(() => {})
      }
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

  // Takvim sütun görünümü: çalışma bloğu olmayan sınav günlerini de içerir
  const birlesikTakvimGunleri = useMemo(() => birlesikTakvimGunleriUret(plan), [plan])
  const toplamHaftaSayfasi = birlesikTakvimGunleri.length
    ? Math.ceil(birlesikTakvimGunleri.length / 7)
    : 1
  const guvenliHaftaSayfasi = Math.min(haftaSayfasi, Math.max(0, toplamHaftaSayfasi - 1))
  const gorunenHaftaGunleri = birlesikTakvimGunleri.slice(
    guvenliHaftaSayfasi * 7,
    guvenliHaftaSayfasi * 7 + 7
  )

  const temaDegistir = () => setTema((t) => (t === 'dark' ? 'light' : 'dark'))

  // Ortak görev satırı bileşeni (Bugün ve Detaylı Takvim için)
  const gorevSatiriRender = (blok) => {
    const bitti = Boolean(blok.tamamlandi)
    const aktifMi = aktifGorev?.id === blok.id && !bitti
    const renk = dersRengiAl(blok.ders)
    const metinRengi = okunakliDersMetinRengi(renk)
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
            <span className="font-semibold" style={{ color: metinRengi }}>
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

  const dengelemeUyariKutusu = (dengelemeUyarisi || sigmayanKonular.length > 0) && (
    <div className="space-y-2">
      {dengelemeUyarisi && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/12 px-3.5 py-2.5 text-xs font-medium"
          style={{ color: 'var(--alert-amber-text)' }}
        >
          <span>{dengelemeUyarisi}</span>
          {dengeYarindanOnerisi && (
            <button
              type="button"
              onClick={() => handleYenidenDengele({ yarindanBasla: true })}
              disabled={dengeleniyor || kredi === 0}
              className="cursor-pointer rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-xs font-bold transition hover:opacity-90"
              style={{ color: 'var(--alert-amber-text)' }}
            >
              Bugün hiç çalışamadım — Yarına Kaydır
            </button>
          )}
        </div>
      )}

      {sigmayanKonular.length > 0 && (
        <div
          role="alert"
          className="rounded-xl border border-amber-500/35 bg-amber-500/12 px-3.5 py-3 text-xs"
          style={{ color: 'var(--alert-amber-text)' }}
        >
          <div className="flex items-start justify-between gap-2">
            <p className="font-bold">
              Günlük çalışma sınırı aşılmadığı için {sigmayanKonular.length} konu yeni plana
              sığmadı:
            </p>
            <button
              type="button"
              onClick={() => setSigmayanKonular([])}
              aria-label="Sığmayan konular uyarısını kapat"
              className="cursor-pointer rounded p-0.5 opacity-80 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <ul className="mt-1.5 list-inside list-disc space-y-0.5 font-medium">
            {sigmayanKonular.slice(0, 8).map((konu) => (
              <li key={konu}>{konu}</li>
            ))}
            {sigmayanKonular.length > 8 && (
              <li>ve +{sigmayanKonular.length - 8} konu daha...</li>
            )}
          </ul>
          <p className="mt-1.5 opacity-90">
            İstersen günlük çalışma saatini artırıp yeniden dengeleyebilirsin.
          </p>
        </div>
      )}
    </div>
  )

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

  const sekmeYukleniyorKart = (
    <div className="au-card flex min-h-[360px] items-center justify-center p-8">
      <div className="flex items-center gap-2.5 text-sm" style={{ color: 'var(--muted)' }}>
        <Loader2 className="h-5 w-5 animate-spin" style={{ color: 'var(--c1)' }} />
        Yükleniyor...
      </div>
    </div>
  )

  if (session && sifreYenilemeModu) {
    return (
      <Suspense fallback={sekmeYukleniyorKart}>
        <SifreYenileEkrani
          email={session.user?.email}
          onTamamlandi={() => {
            setSifreYenilemeModu(false)
            kisaBildirimGoster('Şifren güncellendi, hoş geldin!')
          }}
        />
      </Suspense>
    )
  }

  if (!session) {
    return (
      <Suspense fallback={sekmeYukleniyorKart}>
        <AuthScreen
          tema={tema}
          onTemaDegistir={temaDegistir}
          paletId={paletId}
          onPaletSec={setPaletId}
          baslangicHatasi={authUrlHatasi}
        />
      </Suspense>
    )
  }

  const ilkSinav = yaklasanSinavlar[0] || null
  const digerSinavlar = yaklasanSinavlar.slice(1)
  const bekleyenGorevler = tumGorevler.filter((g) => !g.tamamlandi)

  return (
    <div className="pb-safe-nav relative min-h-[100dvh] md:pb-12">
      <PomoSekmeBasligi
        calisiyor={pomoCalisiyor}
        toplamSn={pomoToplamSn}
        dersAdi={aktifGorev?.ders}
      />
      {/* Aurora v2 Arka Plan Yumuşak Işık Küreleri */}
      <div className="au-ambient">
        <i className="orb orb-1" />
        <i className="orb orb-2" />
        <i className="orb orb-3" />
      </div>

      <div className="relative z-10 mx-auto max-w-6xl px-3 pt-3 sm:px-5 sm:pt-4">
        {/* AURORA v2 YÜZEN ÜST MENÜ */}
        <header className="au-card relative z-30 mb-3.5 flex items-center justify-between gap-2 px-3 py-2.5 sm:mb-4 sm:px-4">
          {/* Logo */}
          <div className="flex shrink-0 items-center gap-2">
            <span
              className="inline-block h-7 w-7 shrink-0 rounded-lg"
              style={{
                background: 'linear-gradient(135deg, var(--c1), var(--c2))',
                boxShadow: '0 4px 14px -3px color-mix(in srgb, var(--c1) 60%, transparent)',
              }}
            />
            <span
              className="whitespace-nowrap text-sm font-bold tracking-tight sm:text-base"
              style={{ color: 'var(--text)' }}
            >
              Sınav Takvimi
            </span>

            {/* Başka sekmedeyken çalışan Pomodoro mini göstergesi */}
            {pomoCalisiyor && aktifSekme !== 'bugun' && aktifSekme !== 'pomodoro' && (
              <UstCubukPomoRozeti
                toplamSn={pomoToplamSn}
                onTikla={() => setAktifSekme('pomodoro')}
              />
            )}
          </div>

          {/* Orta Hap Sekmeler (Masaüstü; ~1210px genişlikte sıkışmaması için whitespace-nowrap) */}
          <nav
            aria-label="Ana menü"
            className="hidden items-center gap-0.5 rounded-xl p-1 md:flex lg:gap-1"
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
                    setDengeYarindanOnerisi(false)
                    setAktifSekme(id)
                  }}
                  className="flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold whitespace-nowrap transition lg:px-3 lg:text-[13px]"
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
                      className="hidden rounded-full px-1.5 py-0.2 text-[10px] font-bold xl:inline-block"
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

          {/* Sağ Araçlar */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {sunucuDurumu.kontrolEdildi && (!sunucuDurumu.bagli || !sunucuDurumu.hazir) && (
              <span
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] font-semibold whitespace-nowrap"
                style={{ color: 'var(--alert-rose-text)' }}
              >
                <span className="h-2 w-2 rounded-full bg-rose-500" />
                <span className="hidden lg:inline">
                  {!sunucuDurumu.bagli ? 'Sunucu Kapalı' : 'Servis Hazır Değil'}
                </span>
              </span>
            )}

            {/* Kalan Kredi Rozeti (Hover yalnızca farede çalışır; dokunmatikte ilk dokunuşta açılır) */}
            <div
              className="relative"
              onPointerEnter={(e) => {
                if (e.pointerType === 'mouse') setKrediBilgiAcik(true)
              }}
              onPointerLeave={(e) => {
                if (e.pointerType === 'mouse') setKrediBilgiAcik(false)
              }}
            >
              <button
                type="button"
                aria-expanded={krediBilgiAcik}
                aria-label={`Kalan kredi: ${kredi !== null ? kredi : 'yükleniyor'}`}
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
                    <strong style={{ color: okunakliDersMetinRengi('var(--c1)') }}>
                      Pazartesi 00:00&apos;da
                    </strong>{' '}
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
              className="hidden h-9 cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold whitespace-nowrap transition hover:opacity-90 md:flex"
              style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">Çıkış</span>
            </button>
          </div>
        </header>

        {/* TÜM SEKMELERDE GÖRÜNEN GENEL HATA BİLDİRİMİ (K3) */}
        {hata && (
          <div
            role="alert"
            className="mb-4 flex items-start justify-between gap-3 rounded-xl border border-rose-500/35 bg-rose-500/12 px-4 py-3 text-xs font-medium"
            style={{ color: 'var(--alert-rose-text)' }}
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{hata}</span>
            </div>
            <button
              type="button"
              onClick={() => setHata('')}
              aria-label="Hata mesajını kapat"
              className="cursor-pointer rounded p-0.5 opacity-80 hover:opacity-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Yerel geliştirme ortamı uyarısı (Canlı kullanıcılara iç dosya yolu göstermez) */}
        {import.meta.env.DEV &&
          sunucuDurumu.kontrolEdildi &&
          sunucuDurumu.bagli &&
          !sunucuDurumu.hazir && (
            <div
              className="au-card mb-4 flex items-start gap-3 border-amber-500/35 bg-amber-500/12 p-4 text-xs"
              style={{ color: 'var(--alert-amber-text)' }}
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Yerel geliştirme uyarısı: Backend ortam değişkenleri (GEMINI_API_KEY /
                SUPABASE_SECRET_KEY) eksik görünüyor.
              </span>
            </div>
          )}

        {/* Plan Yükleniyor / Veri Yükleme Hatası Durumu */}
        {planAciliyor || (ilkVeriYukleniyor && aktifSekme !== 'yeni' && aktifSekme !== 'ayarlar') ? (
          <div className="au-card flex min-h-[420px] items-center justify-center p-8">
            <div className="flex items-center gap-2.5 text-sm" style={{ color: 'var(--muted)' }}>
              <Loader2 className="h-5 w-5 animate-spin" style={{ color: 'var(--c1)' }} />
              Plan yükleniyor...
            </div>
          </div>
        ) : veriYuklemeHatasi && !plan && aktifSekme !== 'yeni' && aktifSekme !== 'ayarlar' ? (
          <div
            role="alert"
            className="au-card flex min-h-[380px] flex-col items-center justify-center p-8 text-center"
          >
            <AlertTriangle
              className="mb-3 h-8 w-8"
              style={{ color: 'var(--alert-amber-text)' }}
            />
            <h2 className="text-base font-bold" style={{ color: 'var(--text)' }}>
              Planların Şu An Yüklenemedi
            </h2>
            <p
              className="mt-1.5 max-w-md text-xs leading-relaxed"
              style={{ color: 'var(--muted)' }}
            >
              {veriYuklemeHatasi} Kayıtlı planların silinmedi; bağlantını kontrol edip tekrar
              deneyebilirsin.
            </p>
            <button
              type="button"
              onClick={() => {
                setVeriYuklemeHatasi('')
                setYuklenenUserId(null)
                kullaniciVerileriniYukle(aktifUserId, false)
              }}
              className="au-btn-primary mt-4 inline-flex cursor-pointer items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Tekrar Dene
            </button>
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
                            color: okunakliDersMetinRengi('var(--c1)'),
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

                        {dengelemeUyariKutusu}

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
                            onClick={() => handleYenidenDengele()}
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
                        toplamSn={pomoToplamSn}
                        calisiyor={pomoCalisiyor}
                        duraklatildi={pomoDuraklatildiSn !== null}
                        tamamlananPomo={aktifGorevTamamlananSeans}
                        onBaslatDuraklat={pomoBaslatDuraklat}
                        onSifirla={pomoSayaciSifirla}
                        onAsamaAtla={pomoAsamaAtla}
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
                                  color: okunakliDersMetinRengi('var(--c1)'),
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

                    {/* KART 4 (SAĞ ALT): TÜM ÇALIŞMA GÜNLERİ RİTMİ VE STRATEJİ */}
                    <section className="au-card flex flex-col justify-between p-4 sm:p-6 lg:col-span-5">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-base font-bold" style={{ color: 'var(--text)' }}>
                            Plan ritmi
                          </h3>
                          <span
                            className="inline-flex items-center gap-1 text-xs font-semibold"
                            style={{ color: okunakliDersMetinRengi('var(--c2)') }}
                          >
                            <Flame className="h-3.5 w-3.5" />
                            {plan.gunluk_plan.length} çalışma günü
                          </span>
                        </div>

                        {/* Yığılmış Günlük Sütun Grafiği (14 günün tamamı gösterilir) */}
                        <div className="mt-4 flex h-44 items-end gap-1.5 overflow-x-auto pb-1">
                          {plan.gunluk_plan.map((gun) => {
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
                                className="flex h-full min-w-[26px] flex-1 cursor-pointer flex-col items-center justify-end gap-1.5"
                              >
                                <div
                                  className="flex w-full max-w-[28px] flex-col-reverse gap-0.5 overflow-hidden rounded-lg transition"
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
                                  className="text-[10px] font-semibold whitespace-nowrap"
                                  style={{
                                    color:
                                      seciliMi || bugunMu ? 'var(--text)' : 'var(--muted)',
                                  }}
                                >
                                  {gunAdi} {gunSayi}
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
                            onClick={() => handleYenidenDengele()}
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

                    {dengelemeUyariKutusu}

                    {/* Yeniden Dengeleme Öncesi Aktif Plan Saat / Tarih Düzenleme Çekmecesi */}
                    {duzenlemeAcik && (
                      <div className="au-card space-y-3 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-bold" style={{ color: 'var(--text)' }}>
                            Aktif Plan Dengeleme Ayarları
                          </p>
                          <span className="text-xs" style={{ color: 'var(--muted)' }}>
                            Günlük süre veya sınav tarihi değiştiyse güncelleyip{' '}
                            <strong>Yeniden Dengele</strong>&apos;ye basabilirsin.
                          </span>
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                          {dengeDersler.map((d, idx) => (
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
                                  maxLength={100}
                                  aria-label={`Ders ${idx + 1} adı`}
                                  value={d.ad}
                                  onChange={(e) =>
                                    dengeDersGuncelle(d.id, 'ad', e.target.value)
                                  }
                                  className="au-input min-w-0 flex-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                                />
                              </div>
                              <input
                                type="date"
                                aria-label={`${d.ad || `Ders ${idx + 1}`} sınav tarihi`}
                                min={bugunIso}
                                max={getFutureDate(365)}
                                value={d.sinav_tarihi}
                                onChange={(e) =>
                                  dengeDersGuncelle(d.id, 'sinav_tarihi', e.target.value)
                                }
                                className="au-input w-full rounded-lg px-2.5 py-1.5 text-xs sm:w-auto"
                              />
                            </div>
                          ))}
                        </div>

                        <div className="flex flex-wrap items-center gap-4 pt-1">
                          <label
                            htmlFor="denge-gunluk-saat"
                            className="text-xs font-semibold"
                            style={{ color: 'var(--muted)' }}
                          >
                            Günlük Çalışma Süresi:{' '}
                            <strong style={{ color: 'var(--text)' }}>
                              {dengeGunlukSaat} saat
                            </strong>
                          </label>
                          <input
                            id="denge-gunluk-saat"
                            type="range"
                            min="1"
                            max="10"
                            step="0.5"
                            value={dengeGunlukSaat}
                            onChange={(e) => {
                              dengeleIstekAnahtariRef.current = null
                              setDengelemeUyarisi('')
                              setDengeYarindanOnerisi(false)
                              setDengeGunlukSaat(Number(e.target.value))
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
                                    guvenliHaftaSayfasi === idx
                                      ? 'var(--c1)'
                                      : 'var(--line)',
                                  backgroundColor:
                                    guvenliHaftaSayfasi === idx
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
                                    style={{
                                      backgroundColor: `color-mix(in srgb, ${dersRengiAl(sinavDersi)} 78%, #0f172a)`,
                                    }}
                                  >
                                    {sinavDersi} sınavı
                                  </div>
                                ))}

                                {gun.calisma_bloklari.length === 0 ? (
                                  <p
                                    className="mt-2 text-center text-[11px]"
                                    style={{ color: 'var(--muted)' }}
                                  >
                                    Planlı çalışma bloğu yok
                                  </p>
                                ) : (
                                  <div className="space-y-1.5">
                                    {gun.calisma_bloklari.map((b) => {
                                      const renk = dersRengiAl(b.ders)
                                      const metinRengi = okunakliDersMetinRengi(renk)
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
                                          className="relative overflow-hidden rounded-lg p-2 text-xs leading-snug transition"
                                          style={{
                                            backgroundColor: `color-mix(in srgb, ${renk} 14%, transparent)`,
                                            borderLeft: `3px solid ${renk}`,
                                            opacity: bitti ? 0.52 : 1,
                                            boxShadow: canli ? `0 0 0 2px ${renk}` : 'none',
                                          }}
                                        >
                                          <div className="flex items-start justify-between gap-1">
                                            <button
                                              type="button"
                                              aria-pressed={bitti}
                                              onClick={() => blokToggle(b.id, bitti)}
                                              className="min-w-0 flex-1 cursor-pointer text-left"
                                            >
                                              <strong
                                                className="block truncate text-[11px] font-bold"
                                                style={{ color: metinRengi }}
                                              >
                                                {b.ders}
                                                {bitti ? ' ✓' : ''}
                                              </strong>
                                              <span
                                                className={`line-clamp-2 block text-[11px] ${
                                                  bitti ? 'line-through' : ''
                                                }`}
                                                style={{ color: 'var(--text)' }}
                                              >
                                                {b.konu}
                                              </span>
                                            </button>

                                            {!bitti && (
                                              <button
                                                type="button"
                                                aria-label={`${b.ders} — ${b.konu} bloğuna odaklan`}
                                                onClick={() => {
                                                  goreveOdakla({ ...b, tarih: gun.tarih })
                                                  setAktifSekme('bugun')
                                                }}
                                                title="Bu bloğa Pomodoro ile odaklan"
                                                className="-m-1 shrink-0 cursor-pointer rounded-md p-1.5 opacity-80 transition hover:opacity-100"
                                                style={{ color: metinRengi }}
                                              >
                                                <Play className="h-3.5 w-3.5 fill-current" />
                                              </button>
                                            )}
                                          </div>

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
                                            {b.sure_dk} dk · {bitti ? tPomo : dPomo}/{tPomo}{' '}
                                            seans
                                          </span>

                                          {canli && (
                                            <CanliPomoIlerlemeCubugu
                                              toplamSn={pomoToplamSn}
                                              renk={renk}
                                            />
                                          )}
                                        </div>
                                      )
                                    })}
                                  </div>
                                )}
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
              <Suspense fallback={sekmeYukleniyorKart}>
                <PomodoroSekmesi
                  aktifGorev={aktifGorev}
                  siradakiGorevler={bekleyenGorevler}
                  dersRengiAl={dersRengiAl}
                  asama={pomoAsama}
                  ayarlar={pomoAyarlari}
                  toplamSn={pomoToplamSn}
                  calisiyor={pomoCalisiyor}
                  odakSayaci={pomoOdakSayaci}
                  toplamOdakDk={toplamOdakDk}
                  pomoSayilari={pomoSayilari}
                  onAsamaSec={pomoAsamaSec}
                  onBaslatDuraklat={pomoBaslatDuraklat}
                  onSifirla={pomoSayaciSifirla}
                  onAsamaAtla={pomoAsamaAtla}
                  onGorevSec={(g) => goreveOdakla(g)}
                  onGorevTamamla={(id, durum) => blokToggle(id, durum)}
                  onAyarlaraGit={() => setAktifSekme('ayarlar')}
                  onYeniPlanAc={() => setAktifSekme('yeni')}
                />
              </Suspense>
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
                      htmlFor="yeni-plan-baslik"
                      className="mb-1.5 block text-xs font-semibold"
                      style={{ color: 'var(--muted)' }}
                    >
                      Plan Başlığı <span className="opacity-70">(opsiyonel)</span>
                    </label>
                    <input
                      id="yeni-plan-baslik"
                      type="text"
                      maxLength={100}
                      placeholder="Örn: Final Haftası — Güz 2026"
                      value={planBasligi}
                      onChange={(e) => {
                        olusturIstekAnahtariRef.current = null
                        setPlanBasligi(e.target.value)
                      }}
                      className="au-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                    />
                  </div>

                  {/* Dinamik Ders Satırları */}
                  <div>
                    <div className="mb-2.5 flex items-center justify-between">
                      <span
                        className="text-xs font-semibold"
                        style={{ color: 'var(--muted)' }}
                      >
                        Dersler · Sınav Tarihi · Zorluk ({dersler.length}/{MAKS_DERS_SAYISI})
                      </span>
                      <button
                        type="button"
                        onClick={dersEkle}
                        disabled={dersler.length >= MAKS_DERS_SAYISI}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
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
                                  maxLength={100}
                                  aria-label={`Ders ${index + 1} adı`}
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
                                  aria-label={`Ders ${index + 1} sınav tarihi`}
                                  min={bugunIso}
                                  max={getFutureDate(365)}
                                  value={ders.sinav_tarihi}
                                  onChange={(e) =>
                                    dersGuncelle(ders.id, 'sinav_tarihi', e.target.value)
                                  }
                                  className="au-input w-full rounded-xl px-3 py-2 text-sm"
                                />
                              </div>

                              {/* Zorluk Seçici + Sil */}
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
                                        aria-label={`Ders ${index + 1} zorluk ${seviye}`}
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
                                    aria-label={`Ders ${index + 1} sil`}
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
                                  maxLength={500}
                                  aria-label={`Ders ${index + 1} alt konuları`}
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
                        htmlFor="yeni-gunluk-saat"
                        className="flex items-center gap-1.5 font-semibold"
                        style={{ color: 'var(--muted)' }}
                      >
                        <Clock className="h-3.5 w-3.5" style={{ color: 'var(--c1)' }} />
                        Günlük Çalışma Süresi
                      </label>
                      <span className="font-bold" style={{ color: 'var(--text)' }}>
                        {gunlukSaat} saat{' '}
                        <span className="font-normal" style={{ color: 'var(--muted)' }}>
                          (≈ {Math.round((gunlukSaat * 60) / pomoAyarlari.odakDk)} seans)
                        </span>
                      </span>
                    </div>

                    <input
                      id="yeni-gunluk-saat"
                      type="range"
                      min="1"
                      max="10"
                      step="0.5"
                      value={gunlukSaat}
                      onChange={(e) => {
                        olusturIstekAnahtariRef.current = null
                        setGunlukSaat(Number(e.target.value))
                      }}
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
                SEKME 5: GEÇMİŞ PLANLARIM (ONAYLI SİLME İLE)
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
                    Kaydedilmiş planlarını tek tıkla açabilir veya güvenle silebilirsin.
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
                      const onayBekliyor = silOnayPlanId === p.id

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
                              {p.toplam_kalan_gun} çalışma günü · {p.gunluk_saat} saat/gün ·{' '}
                              {formatShortDateTime(p.created_at)}
                            </p>
                          </div>

                          <div
                            className="flex items-center gap-2"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {onayBekliyor ? (
                              <>
                                <button
                                  type="button"
                                  onClick={(e) => handlePlanSil(e, p.id)}
                                  className="cursor-pointer rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-bold"
                                  style={{ color: 'var(--alert-rose-text)' }}
                                >
                                  Evet, Sil
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setSilOnayPlanId(null)}
                                  className="cursor-pointer rounded-xl border px-3 py-1.5 text-xs font-semibold"
                                  style={{
                                    borderColor: 'var(--line)',
                                    color: 'var(--muted)',
                                  }}
                                >
                                  Vazgeç
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handlePlanSec(p.id)}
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
                                  onClick={() => setSilOnayPlanId(p.id)}
                                  aria-label={`${p.baslik} planını sil`}
                                  title="Planı sil"
                                  className="cursor-pointer rounded-xl border p-2 transition hover:text-rose-500"
                                  style={{
                                    borderColor: 'var(--line)',
                                    color: 'var(--muted)',
                                  }}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </>
                            )}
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
              <Suspense fallback={sekmeYukleniyorKart}>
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
                    pomoGunlukSayaclariSifirla()
                    kisaBildirimGoster('Yerel seans sayaçları sıfırlandı.')
                  }}
                  email={session.user.email}
                  sifreliHesap={
                    Array.isArray(session.user.identities) && session.user.identities.length > 0
                      ? session.user.identities.some((i) => i.provider === 'email')
                      : (session.user.app_metadata?.providers || ['email']).includes('email')
                  }
                  onSifreDegisti={() => kisaBildirimGoster('Şifren başarıyla güncellendi.')}
                  kredi={kredi}
                  onCikisYap={() => supabase.auth.signOut()}
                />
              </Suspense>
            )}
          </>
        )}
      </div>

      {/* Plan Üretilirken / Dengelenirken Canlı Adım Katmanı (Alt menünün üstünde z-50 modal) */}
      {(yukleniyor || dengeleniyor) && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={dengeleniyor ? 'Takvim yeniden dengeleniyor' : 'Plan hazırlanıyor'}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
        >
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

      {/* MOBİL ALT UYGULAMA MENÜSÜ */}
      <nav
        aria-label="Mobil alt menü"
        className="au-bottom-dock fixed inset-x-0 bottom-0 z-40 grid grid-cols-6 pt-1.5 md:hidden"
      >
        {MENULER.map(({ id, mobilEtiket, Ikon }) => {
          const aktif = aktifSekme === id
          return (
            <button
              key={id}
              type="button"
              disabled={yukleniyor || dengeleniyor}
              onClick={() => {
                setHata('')
                setDengelemeUyarisi('')
                setDengeYarindanOnerisi(false)
                setAktifSekme(id)
              }}
              className="relative flex min-h-[52px] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl px-0.5 py-1 transition disabled:opacity-50"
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

      {/* Alt Bildirim Çubuğu (Toast — mobil alt menüyle çakışmaz) */}
      {bildirim && (
        <div
          role="status"
          className="au-toast-offset fixed right-3 left-3 z-50 mx-auto max-w-sm rounded-xl px-4 py-2.5 text-center text-xs font-semibold shadow-xl md:right-auto md:left-1/2 md:w-auto md:-translate-x-1/2"
          style={{
            backgroundColor: 'var(--text)',
            color: 'var(--bg)',
          }}
        >
          {bildirim}
        </div>
      )}

      {icsModalAcik && (
        <Suspense fallback={null}>
          <TakvimIndirModal
            plan={plan}
            acik={icsModalAcik}
            onKapat={icsModalKapat}
          />
        </Suspense>
      )}
    </div>
  )
}
