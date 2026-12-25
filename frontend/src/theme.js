// Aurora v2 — Dengeli renk paletleri ve ders renk eşleştirme yardımcıları

export const AURORA_PALETLERI = [
  {
    id: 'kuzey',
    ad: 'Kuzey Işığı',
    renkler: ['#7c6ff6', '#2bb8c9', '#e0749c', '#d97706', '#38bdf8'],
  },
  {
    id: 'safir',
    ad: 'Safir & Kehribar',
    renkler: ['#4b83f2', '#22b59b', '#d97706', '#a855f7', '#ec4899'],
  },
  {
    id: 'safak',
    ad: 'Şafak',
    renkler: ['#e26d5a', '#8c6ff0', '#2e9e93', '#d97706', '#4b83f2'],
  },
  {
    id: 'zumrut',
    ad: 'Zümrüt & İndigo',
    renkler: ['#24a379', '#5c7cfa', '#d97757', '#a855f7', '#22a6b8'],
  },
]

const TEMA_ANAHTARI = 'sinav_aurora_tema'
const PALET_ANAHTARI = 'sinav_aurora_palet'

export function baslangicTemasiAl() {
  try {
    const kayitli = localStorage.getItem(TEMA_ANAHTARI)
    if (kayitli === 'dark' || kayitli === 'light') return kayitli
  } catch {
    // localStorage erişilemezse varsayılana düş
  }
  return 'dark'
}

export function baslangicPaletiAl() {
  try {
    const kayitli = localStorage.getItem(PALET_ANAHTARI)
    if (AURORA_PALETLERI.some((p) => p.id === kayitli)) return kayitli
  } catch {
    // localStorage erişilemezse varsayılana düş
  }
  return 'kuzey'
}

export function temayiUygula(tema, paletId) {
  const koyuMu = tema === 'dark'
  const bgHex = koyuMu ? '#090c15' : '#eef1fa'
  const kok = document.documentElement

  kok.classList.toggle('dark', koyuMu)
  kok.style.colorScheme = koyuMu ? 'dark' : 'light'
  kok.style.backgroundColor = bgHex
  if (document.body) {
    document.body.style.backgroundColor = bgHex
  }

  const meta = document.getElementById('meta-theme-color')
  if (meta) {
    meta.setAttribute('content', bgHex)
  }

  const seciliPalet =
    AURORA_PALETLERI.find((p) => p.id === paletId) || AURORA_PALETLERI[0]

  seciliPalet.renkler.forEach((hex, idx) => {
    kok.style.setProperty(`--c${idx + 1}`, hex)
  })

  try {
    localStorage.setItem(TEMA_ANAHTARI, tema)
    localStorage.setItem(PALET_ANAHTARI, paletId)
  } catch {
    // gizli sekme vb. hataları yoksay
  }
}

export function turkceAnahtar(metin) {
  return (metin || '').replaceAll('İ', 'i').replaceAll('I', 'ı').toLowerCase().trim()
}

// Açık modda tüm Aurora paletlerinde >= 5.24:1 (WCAG AA 4.5:1 üstü), koyu modda >= 7.54:1 kontrast sağlar
export function okunakliDersMetinRengi(renkVar) {
  return `color-mix(in srgb, ${renkVar} 46%, var(--text))`
}

// Plandaki her derse tutarlı bir renk değişkeni (--c1 .. --c5) atar
export function dersRenkHaritasiOlustur(dersListesi = [], gunlukPlan = []) {
  const harita = new Map()
  let sayac = 0

  const ekle = (dersAdi) => {
    const k = turkceAnahtar(dersAdi)
    if (!k || harita.has(k)) return
    harita.set(k, (sayac % 5) + 1)
    sayac += 1
  }

  dersListesi.forEach((d) => ekle(d?.ad))
  gunlukPlan.forEach((gun) => {
    gun?.calisma_bloklari?.forEach((b) => ekle(b?.ders))
  })

  return (dersAdi) => {
    const idx = harita.get(turkceAnahtar(dersAdi)) || 1
    return `var(--c${idx})`
  }
}
