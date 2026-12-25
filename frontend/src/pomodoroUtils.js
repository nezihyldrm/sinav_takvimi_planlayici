export const POMO_AYAR_ANAHTARI = 'sinav_pomo_ayarlari_v1'

export const VARSAYILAN_POMO_AYARLARI = {
  odakDk: 25,
  kisaMolaDk: 5,
  uzunMolaDk: 15,
  uzunMolaAraligi: 4,
  sesAcik: true,
  bildirimAcik: true,
  otomatikMola: false,
  otomatikTamamla: true,
}

export const POMODORO_ASAMA_ETIKETLERI = {
  odak: 'Odak',
  kisa: 'Kısa Mola',
  uzun: 'Uzun Mola',
}

export function pomoAyarlariniOku() {
  try {
    const ham = localStorage.getItem(POMO_AYAR_ANAHTARI)
    if (!ham) return { ...VARSAYILAN_POMO_AYARLARI }
    const veri = JSON.parse(ham)
    return {
      odakDk: Math.min(90, Math.max(5, Number(veri.odakDk) || 25)),
      kisaMolaDk: Math.min(30, Math.max(1, Number(veri.kisaMolaDk) || 5)),
      uzunMolaDk: Math.min(60, Math.max(5, Number(veri.uzunMolaDk) || 15)),
      uzunMolaAraligi: Math.min(8, Math.max(2, Number(veri.uzunMolaAraligi) || 4)),
      sesAcik: veri.sesAcik !== false,
      bildirimAcik: veri.bildirimAcik !== false,
      otomatikMola: Boolean(veri.otomatikMola),
      otomatikTamamla: veri.otomatikTamamla !== false,
    }
  } catch {
    return { ...VARSAYILAN_POMO_AYARLARI }
  }
}

export function pomoAyarlariniKaydet(ayarlar) {
  try {
    localStorage.setItem(POMO_AYAR_ANAHTARI, JSON.stringify(ayarlar))
  } catch {
    // localStorage erişilemezse yoksay
  }
}

export function asamaSuresiSn(
  asama,
  ayarlar = VARSAYILAN_POMO_AYARLARI,
  aktifGorev = null,
  tamamlananSeans = 0
) {
  if (asama === 'kisa') return ayarlar.kisaMolaDk * 60
  if (asama === 'uzun') return ayarlar.uzunMolaDk * 60
  if (aktifGorev && Number(aktifGorev.sure_dk) > 0) {
    const kalanBlokDk =
      Number(aktifGorev.sure_dk) - (Number(tamamlananSeans) || 0) * ayarlar.odakDk
    // Yalnızca pozitif kalan süre varsa kısalt; blok süresi zaten dolduysa (ekstra seans) tam odak süresine dön
    if (kalanBlokDk > 0) {
      return Math.min(ayarlar.odakDk, kalanBlokDk) * 60
    }
  }
  return ayarlar.odakDk * 60
}

export function pomodoroToplamHesapla(sureDk, odakDk = 25) {
  const blokDk = Number(sureDk) || 30
  const seansDk = Math.max(5, Number(odakDk) || 25)
  return Math.max(1, Math.ceil(blokDk / seansDk))
}

export function sureFormatla(saniye) {
  const guvenli = Math.max(0, Math.floor(saniye))
  const dk = String(Math.floor(guvenli / 60)).padStart(2, '0')
  const sn = String(guvenli % 60).padStart(2, '0')
  return `${dk}:${sn}`
}

export function bildirimIzniDurumu() {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported'
  }
  return Notification.permission || 'default'
}

export async function bildirimIzniIste() {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported'
  }
  if (Notification.permission !== 'default') {
    return Notification.permission
  }
  try {
    return await Notification.requestPermission()
  } catch {
    return Notification.permission || 'default'
  }
}

export function tarayiciBildirimiGonder(baslik, govde) {
  if (typeof window === 'undefined' || !('Notification' in window)) return false
  if (Notification.permission !== 'granted') return false

  const secenekler = {
    body: govde,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: 'sinav-takvimi-pomodoro',
  }

  // N3: Android Chrome doğrudan new Notification() yerine ServiceWorkerRegistration.showNotification() gerektirir
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    navigator.serviceWorker
      .getRegistration()
      .then((reg) => {
        if (reg && typeof reg.showNotification === 'function') {
          return reg.showNotification(baslik, secenekler)
        }
        try {
          new Notification(baslik, secenekler)
        } catch {
          // desteklenmiyorsa yoksay
        }
        return undefined
      })
      .catch(() => {
        try {
          new Notification(baslik, secenekler)
        } catch {
          // yoksay
        }
      })
    return true
  }

  try {
    new Notification(baslik, secenekler)
    return true
  } catch {
    return false
  }
}
