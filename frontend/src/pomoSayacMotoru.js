import { useSyncExternalStore } from 'react'

/**
 * Kalıcı (localStorage) ve İzole Pomodoro Zamanlayıcı Motoru (O8 + Q12)
 *
 * - Saniyelik geri sayım (kalanSn) yalnızca yaprak sayaç bileşenlerine (PomodoroKart,
 *   PomodoroSekmesi, UstCubukPomoRozeti, PomoSekmeBasligi) yayınlanır; App.jsx yeniden çizilmez (Q12).
 * - Bitiş zamanı (bitisZamaniMs), duraklatılan süre ve aşama bilgileri kullanıcı bazlı
 *   localStorage anahtarında saklanır; sayfa yenilense bile kalan süre kaybolmaz (O8).
 */

const OTURUM_ANAHTAR_ONEKI = 'sinav_pomo_oturum_v1_'

const VARSAYILAN_YAPI = Object.freeze({
  calisiyor: false,
  duraklatildiSn: null,
  asama: 'odak',
  aktifGorevId: null,
  odakSayaci: 0,
  toplamOdakDk: 0,
  suresiDoldu: false,
  bitenSeansSn: 0,
})

let aktifUserId = null
let aktifGunIso = ''
let bitisZamaniMs = null
let calisanToplamSn = 0
let kalanSn = 0
let yapi = { ...VARSAYILAN_YAPI }
let intervalId = null
let gorunurlukDinleyiciBagli = false

const yapiDinleyicileri = new Set()
const saniyeDinleyicileri = new Set()

function oturumAnahtari(userId) {
  return userId ? `${OTURUM_ANAHTAR_ONEKI}${userId}` : null
}

function yapiDinleyicileriniBildir() {
  yapiDinleyicileri.forEach((fn) => fn())
}

function saniyeDinleyicileriniBildir() {
  saniyeDinleyicileri.forEach((fn) => fn())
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
        aktifGorevId: yapi.aktifGorevId,
        odakSayaci: yapi.odakSayaci,
        toplamOdakDk: yapi.toplamOdakDk,
        gunIso: aktifGunIso,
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
    araligiDurdur()
    const bitenSn = calisanToplamSn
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
    })
    return
  }
  if (yeniKalan !== kalanSn) {
    kalanSn = yeniKalan
    // Yalnızca saniye abonelerini uyar: App.jsx yeniden render OLMAZ!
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
  // Aynı kullanıcı zaten yüklüyse çalışan sayacı bozma
  if (aktifUserId === userId) {
    aktifGunIso = gunIso || aktifGunIso
    return
  }

  araligiDurdur()
  aktifUserId = userId
  aktifGunIso = gunIso || ''
  bitisZamaniMs = null
  calisanToplamSn = 0
  kalanSn = 0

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

  const gecerliAsama = ['odak', 'kisa', 'uzun'].includes(kayitli.asama)
    ? kayitli.asama
    : 'odak'
  const ayniGunMu = !gunIso || !kayitli.gunIso || kayitli.gunIso === gunIso
  const odakSayaci = Math.max(0, Math.floor(Number(kayitli.odakSayaci) || 0))
  const toplamOdakDk = ayniGunMu
    ? Math.max(0, Math.floor(Number(kayitli.toplamOdakDk) || 0))
    : 0
  const aktifGorevId = kayitli.aktifGorevId || null

  if (kayitli.calisiyor && Number(kayitli.bitisZamaniMs) > 0) {
    const kalan = Math.ceil((Number(kayitli.bitisZamaniMs) - Date.now()) / 1000)
    const kayitliToplam = Math.max(0, Math.floor(Number(kayitli.calisanToplamSn) || 0))
    if (kalan > 0) {
      bitisZamaniMs = Number(kayitli.bitisZamaniMs)
      calisanToplamSn = kayitliToplam || kalan
      kalanSn = kalan
      yapi = {
        calisiyor: true,
        duraklatildiSn: null,
        asama: gecerliAsama,
        aktifGorevId,
        odakSayaci,
        toplamOdakDk,
        suresiDoldu: false,
        bitenSeansSn: 0,
      }
      araligiBaslat()
      yapiDinleyicileriniBildir()
      saniyeDinleyicileriniBildir()
      return
    }

    // Sekme kapalıyken veya yenileme sırasında süre dolmuşsa tamamlanma olayını tetikle
    yapi = {
      calisiyor: false,
      duraklatildiSn: null,
      asama: gecerliAsama,
      aktifGorevId,
      odakSayaci,
      toplamOdakDk,
      suresiDoldu: true,
      bitenSeansSn: kayitliToplam,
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
    aktifGorevId,
    odakSayaci,
    toplamOdakDk,
    suresiDoldu: false,
    bitenSeansSn: 0,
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
  yapi = { ...VARSAYILAN_YAPI }
  yapiDinleyicileriniBildir()
  saniyeDinleyicileriniBildir()
}

export function pomoBaslat({ sureSn, aktifGorevId = yapi.aktifGorevId, asama = yapi.asama }) {
  const guvenliSn = Math.max(1, Math.floor(Number(sureSn) || 60))
  bitisZamaniMs = Date.now() + guvenliSn * 1000
  calisanToplamSn = guvenliSn
  kalanSn = guvenliSn
  yapi = {
    ...yapi,
    calisiyor: true,
    duraklatildiSn: null,
    asama,
    aktifGorevId,
    suresiDoldu: false,
    bitenSeansSn: 0,
  }
  yerelDepoyaKaydet()
  araligiBaslat()
  yapiDinleyicileriniBildir()
  saniyeDinleyicileriniBildir()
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
    ...ekAlanlar,
  })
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

/**
 * App.jsx tarafından kullanılır: geri sayım akarken tetiklenmez, yalnızca aşama/durum değiştiğinde güncellenir.
 */
export function usePomoYapisi() {
  return useSyncExternalStore(yapiAboneOl, pomoYapiAl, pomoYapiAl)
}

/**
 * Yalnızca küçük sayaç gösterge bileşenleri tarafından kullanılır: saniyede 1 kez sadece o bileşeni günceller.
 */
export function usePomoKalanSn(varsayilanToplamSn) {
  return useSyncExternalStore(
    saniyeAboneOl,
    () => pomoAnlikKalanSnAl(varsayilanToplamSn),
    () => varsayilanToplamSn
  )
}
