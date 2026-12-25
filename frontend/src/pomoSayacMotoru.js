import { useSyncExternalStore } from 'react'

/**
 * Kalıcı (localStorage) ve İzole Pomodoro Zamanlayıcı Motoru (O8 + Q12 + N2)
 *
 * - Saniyelik geri sayım (kalanSn) yalnızca yaprak sayaç bileşenlerine yayınlanır; App.jsx yeniden çizilmez (Q12).
 * - Bitiş zamanı, aktif plan kimliği (aktifPlanId), görev kimliği (aktifGorevId) ve gün bazlı
 *   odak dakikaları kullanıcı bazlı localStorage anahtarında saklanır (O8 & N2).
 * - Geçmiş bir günde süresi dolmuş sayaç bugünün çalışma dakikasına eklenmez, bittiği güne yazılır (N2).
 */

const OTURUM_ANAHTAR_ONEKI = 'sinav_pomo_oturum_v1_'

const VARSAYILAN_YAPI = Object.freeze({
  calisiyor: false,
  duraklatildiSn: null,
  asama: 'odak',
  aktifPlanId: null,
  aktifGorevId: null,
  odakSayaci: 0,
  toplamOdakDk: 0,
  suresiDoldu: false,
  bitenSeansSn: 0,
  bitenGunIso: '',
})

let aktifUserId = null
let aktifGunIso = ''
let bitisZamaniMs = null
let calisanToplamSn = 0
let kalanSn = 0
let gunlukOdakHaritasi = {}
let yapi = { ...VARSAYILAN_YAPI }
let intervalId = null
let gorunurlukDinleyiciBagli = false

const yapiDinleyicileri = new Set()
const saniyeDinleyicileri = new Set()

export function tarihMsDenIstanbulIso(zamanMs) {
  const dt = new Date(Number(zamanMs) || Date.now())
  try {
    const parcalar = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Istanbul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(dt)
    const y = parcalar.find((p) => p.type === 'year')?.value
    const m = parcalar.find((p) => p.type === 'month')?.value
    const d = parcalar.find((p) => p.type === 'day')?.value
    if (y && m && d) return `${y}-${m}-${d}`
  } catch {
    // yedek
  }
  const y = dt.getFullYear()
  const m = String(dt.getMonth() + 1).padStart(2, '0')
  const d = String(dt.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function oturumAnahtari(userId) {
  return userId ? `${OTURUM_ANAHTAR_ONEKI}${userId}` : null
}

function yapiDinleyicileriniBildir() {
  yapiDinleyicileri.forEach((fn) => fn())
}

function saniyeDinleyicileriniBildir() {
  saniyeDinleyicileri.forEach((fn) => fn())
}

function gunlukHaritaTemizle(harita) {
  if (!harita || typeof harita !== 'object') return {}
  const anahtarlar = Object.keys(harita)
    .filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k))
    .sort()
    .slice(-30)
  const temiz = {}
  anahtarlar.forEach((k) => {
    const dk = Math.max(0, Math.floor(Number(harita[k]) || 0))
    if (dk > 0) temiz[k] = dk
  })
  return temiz
}

function yerelDepoyaKaydet() {
  const anahtar = oturumAnahtari(aktifUserId)
  if (!anahtar || typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(
      anahtar,
      JSON.stringify({
        calisiyor: yapi.calisiyor,
        bitisZamaniMs,
        calisanToplamSn,
        duraklatildiSn: yapi.duraklatildiSn,
        asama: yapi.asama,
        aktifPlanId: yapi.aktifPlanId,
        aktifGorevId: yapi.aktifGorevId,
        odakSayaci: yapi.odakSayaci,
        toplamOdakDk: yapi.toplamOdakDk,
        gunIso: aktifGunIso,
        gunlukOdakHaritasi,
      })
    )
  } catch {
    // localStorage dolu/kapalıysa sessizce geç
  }
}

function araligiDurdur() {
  if (intervalId !== null) {
    clearInterval(intervalId)
    intervalId = null
  }
}

function yapiGuncelle(kismi, kaydet = true) {
  yapi = { ...yapi, ...kismi }
  if (kaydet) {
    yerelDepoyaKaydet()
  }
  yapiDinleyicileriniBildir()
  saniyeDinleyicileriniBildir()
}

function saniyeKontrolEt() {
  if (!yapi.calisiyor || !bitisZamaniMs) return
  const yeniKalan = Math.ceil((bitisZamaniMs - Date.now()) / 1000)
  if (yeniKalan <= 0) {
    const bitisMs = bitisZamaniMs
    const bitenSn = calisanToplamSn
    araligiDurdur()
    bitisZamaniMs = null
    calisanToplamSn = 0
    if (kalanSn !== 0) {
      kalanSn = 0
      saniyeDinleyicileriniBildir()
    }
    yapiGuncelle({
      calisiyor: false,
      duraklatildiSn: null,
      suresiDoldu: true,
      bitenSeansSn: bitenSn,
      bitenGunIso: tarihMsDenIstanbulIso(bitisMs),
    })
    return
  }
  if (yeniKalan !== kalanSn) {
    kalanSn = yeniKalan
    saniyeDinleyicileriniBildir()
  }
}

function araligiBaslat() {
  araligiDurdur()
  intervalId = setInterval(saniyeKontrolEt, 500)
  if (!gorunurlukDinleyiciBagli && typeof document !== 'undefined') {
    gorunurlukDinleyiciBagli = true
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        saniyeKontrolEt()
      }
    })
  }
}

export function pomoKullaniciYukle(userId, gunIso) {
  if (!userId) {
    pomoBellekTemizle()
    return
  }
  if (aktifUserId === userId) {
    if (gunIso && gunIso !== aktifGunIso) {
      aktifGunIso = gunIso
      yapiGuncelle({ toplamOdakDk: gunlukOdakHaritasi[aktifGunIso] || 0 })
    }
    return
  }

  araligiDurdur()
  aktifUserId = userId
  aktifGunIso = gunIso || tarihMsDenIstanbulIso(Date.now())
  bitisZamaniMs = null
  calisanToplamSn = 0
  kalanSn = 0
  gunlukOdakHaritasi = {}

  let kayitli = null
  try {
    const ham =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem(oturumAnahtari(userId))
        : null
    if (ham) kayitli = JSON.parse(ham)
  } catch {
    kayitli = null
  }

  if (!kayitli || typeof kayitli !== 'object') {
    yapi = { ...VARSAYILAN_YAPI }
    yapiDinleyicileriniBildir()
    saniyeDinleyicileriniBildir()
    return
  }

  gunlukOdakHaritasi = gunlukHaritaTemizle(kayitli.gunlukOdakHaritasi)
  if (
    Object.keys(gunlukOdakHaritasi).length === 0 &&
    kayitli.gunIso &&
    Number(kayitli.toplamOdakDk) > 0
  ) {
    gunlukOdakHaritasi[kayitli.gunIso] = Math.floor(Number(kayitli.toplamOdakDk))
  }

  const gecerliAsama = ['odak', 'kisa', 'uzun'].includes(kayitli.asama)
    ? kayitli.asama
    : 'odak'
  const ayniGunMu = !kayitli.gunIso || kayitli.gunIso === aktifGunIso
  const odakSayaci = ayniGunMu
    ? Math.max(0, Math.floor(Number(kayitli.odakSayaci) || 0))
    : 0
  const bugunOdakDk = gunlukOdakHaritasi[aktifGunIso] || 0
  const aktifPlanId = kayitli.aktifPlanId || null
  const aktifGorevId = kayitli.aktifGorevId || null

  if (kayitli.calisiyor && Number(kayitli.bitisZamaniMs) > 0) {
    const bitisMs = Number(kayitli.bitisZamaniMs)
    const kalan = Math.ceil((bitisMs - Date.now()) / 1000)
    const kayitliToplam = Math.max(0, Math.floor(Number(kayitli.calisanToplamSn) || 0))
    if (kalan > 0) {
      bitisZamaniMs = bitisMs
      calisanToplamSn = kayitliToplam || kalan
      kalanSn = kalan
      yapi = {
        calisiyor: true,
        duraklatildiSn: null,
        asama: gecerliAsama,
        aktifPlanId,
        aktifGorevId,
        odakSayaci,
        toplamOdakDk: bugunOdakDk,
        suresiDoldu: false,
        bitenSeansSn: 0,
        bitenGunIso: '',
      }
      araligiBaslat()
      yapiDinleyicileriniBildir()
      saniyeDinleyicileriniBildir()
      return
    }

    // Sekme kapalıyken süre dolmuşsa bittiği gerçek günü (bitenGunIso) kaydet ki eski gün bugüne yazılmasın (N2)
    yapi = {
      calisiyor: false,
      duraklatildiSn: null,
      asama: gecerliAsama,
      aktifPlanId,
      aktifGorevId,
      odakSayaci,
      toplamOdakDk: bugunOdakDk,
      suresiDoldu: true,
      bitenSeansSn: kayitliToplam,
      bitenGunIso: tarihMsDenIstanbulIso(bitisMs),
    }
    yerelDepoyaKaydet()
    yapiDinleyicileriniBildir()
    saniyeDinleyicileriniBildir()
    return
  }

  const duraklatildi =
    kayitli.duraklatildiSn !== null &&
    kayitli.duraklatildiSn !== undefined &&
    Number(kayitli.duraklatildiSn) > 0
      ? Math.floor(Number(kayitli.duraklatildiSn))
      : null

  yapi = {
    calisiyor: false,
    duraklatildiSn: duraklatildi,
    asama: gecerliAsama,
    aktifPlanId,
    aktifGorevId,
    odakSayaci,
    toplamOdakDk: bugunOdakDk,
    suresiDoldu: false,
    bitenSeansSn: 0,
    bitenGunIso: '',
  }
  yapiDinleyicileriniBildir()
  saniyeDinleyicileriniBildir()
}

export function pomoBellekTemizle() {
  araligiDurdur()
  aktifUserId = null
  aktifGunIso = ''
  bitisZamaniMs = null
  calisanToplamSn = 0
  kalanSn = 0
  gunlukOdakHaritasi = {}
  yapi = { ...VARSAYILAN_YAPI }
  yapiDinleyicileriniBildir()
  saniyeDinleyicileriniBildir()
}

export function pomoBaslat({
  sureSn,
  aktifPlanId = yapi.aktifPlanId,
  aktifGorevId = yapi.aktifGorevId,
  asama = yapi.asama,
}) {
  const guvenliSn = Math.max(1, Math.floor(Number(sureSn) || 60))
  bitisZamaniMs = Date.now() + guvenliSn * 1000
  calisanToplamSn = guvenliSn
  kalanSn = guvenliSn
  yapi = {
    ...yapi,
    calisiyor: true,
    duraklatildiSn: null,
    asama,
    aktifPlanId: aktifPlanId || null,
    aktifGorevId: aktifGorevId || null,
    suresiDoldu: false,
    bitenSeansSn: 0,
    bitenGunIso: '',
  }
  yerelDepoyaKaydet()
  araligiBaslat()
  yapiDinleyicileriniBildir()
  saniyeDinleyicileriniBildir()
}

/**
 * Tamamlanan odak süresini sayacın BİTTİĞİ güne (hedefGunIso) yazar;
 * böylece 3 gün önce dolmuş bir sayaç bugünün toplamOdakDk değerini şişirmez (N2).
 */
export function pomoOdakTamamlaKaydet({
  kazanilanDk,
  hedefGunIso,
  yeniOdakSayaci,
  sonrakiAsama,
  sonrakiAktifPlanId,
  sonrakiAktifGorevId,
  otomatikMola = false,
  molaSn = 300,
}) {
  const yazilacakGun = hedefGunIso || aktifGunIso || tarihMsDenIstanbulIso(Date.now())
  const eklenen = Math.max(0, Math.floor(Number(kazanilanDk) || 0))
  if (eklenen > 0 && yazilacakGun) {
    gunlukOdakHaritasi = gunlukHaritaTemizle({
      ...gunlukOdakHaritasi,
      [yazilacakGun]: (gunlukOdakHaritasi[yazilacakGun] || 0) + eklenen,
    })
  }
  const bugunOdakDk = gunlukOdakHaritasi[aktifGunIso] || 0
  const bugunBittiMi = yazilacakGun === aktifGunIso
  const guncelOdakSayaci = bugunBittiMi ? yeniOdakSayaci : yapi.odakSayaci

  if (otomatikMola && bugunBittiMi) {
    yapi = {
      ...yapi,
      odakSayaci: guncelOdakSayaci,
      toplamOdakDk: bugunOdakDk,
    }
    pomoBaslat({
      sureSn: molaSn,
      asama: sonrakiAsama,
      aktifPlanId: sonrakiAktifPlanId,
      aktifGorevId: sonrakiAktifGorevId,
    })
    return
  }

  pomoSifirla({
    asama: bugunBittiMi ? sonrakiAsama : 'odak',
    aktifPlanId: sonrakiAktifPlanId,
    aktifGorevId: sonrakiAktifGorevId,
    odakSayaci: guncelOdakSayaci,
    toplamOdakDk: bugunOdakDk,
  })
}

export function pomoDuraklat() {
  if (!yapi.calisiyor) return
  const guncelKalan = bitisZamaniMs
    ? Math.max(1, Math.ceil((bitisZamaniMs - Date.now()) / 1000))
    : Math.max(1, kalanSn)
  araligiDurdur()
  bitisZamaniMs = null
  calisanToplamSn = 0
  kalanSn = guncelKalan
  yapiGuncelle({
    calisiyor: false,
    duraklatildiSn: guncelKalan,
    suresiDoldu: false,
    bitenSeansSn: 0,
    bitenGunIso: '',
  })
}

export function pomoSifirla(ekAlanlar = {}) {
  araligiDurdur()
  bitisZamaniMs = null
  calisanToplamSn = 0
  kalanSn = 0
  yapiGuncelle({
    calisiyor: false,
    duraklatildiSn: null,
    suresiDoldu: false,
    bitenSeansSn: 0,
    bitenGunIso: '',
    ...ekAlanlar,
  })
}

export function pomoGunlukSayaclariSifirla() {
  gunlukOdakHaritasi = {}
  yapiGuncelle({
    odakSayaci: 0,
    toplamOdakDk: 0,
    duraklatildiSn: null,
  })
}

export function pomoGunlukOdakHaritasiAl() {
  return { ...gunlukOdakHaritasi }
}

export function pomoYapiGuncelle(kismi) {
  yapiGuncelle(kismi)
}

export function pomoAnlikKalanSnAl(varsayilanToplamSn = 1500) {
  if (yapi.calisiyor && bitisZamaniMs) {
    return kalanSn > 0
      ? kalanSn
      : Math.max(0, Math.ceil((bitisZamaniMs - Date.now()) / 1000))
  }
  if (yapi.duraklatildiSn !== null) {
    return yapi.duraklatildiSn
  }
  return varsayilanToplamSn
}

export function pomoYapiAl() {
  return yapi
}

function yapiAboneOl(dinleyici) {
  yapiDinleyicileri.add(dinleyici)
  return () => yapiDinleyicileri.delete(dinleyici)
}

function saniyeAboneOl(dinleyici) {
  saniyeDinleyicileri.add(dinleyici)
  return () => saniyeDinleyicileri.delete(dinleyici)
}

export function usePomoYapisi() {
  return useSyncExternalStore(yapiAboneOl, pomoYapiAl, pomoYapiAl)
}

export function usePomoKalanSn(varsayilanToplamSn) {
  return useSyncExternalStore(
    saniyeAboneOl,
    () => pomoAnlikKalanSnAl(varsayilanToplamSn),
    () => varsayilanToplamSn
  )
}
