// Supabase Auth yardımcıları: Türkçe hata çevirisi, URL hata dönüşü ve Google giriş bayrağı

export const SIFRE_MIN_UZUNLUK = 6

// Google ile Giriş düğmesi yalnızca Supabase panelinde Google sağlayıcısı açıldıktan sonra
// VITE_GOOGLE_GIRIS_AKTIF=true ortam değişkeniyle görünür olur (yarım kurulumda bozuk sayfa göstermemek için).
export const GOOGLE_GIRIS_AKTIF = import.meta.env?.VITE_GOOGLE_GIRIS_AKTIF === 'true'

export function authHatasiniTurkcelestir(message) {
  const lower = (message || '').toLowerCase()
  if (lower.includes('invalid login credentials')) {
    return 'E-posta veya şifre hatalı. Lütfen kontrol edip tekrar dene.'
  }
  if (lower.includes('email not confirmed')) {
    return 'E-posta adresin henüz doğrulanmamış. Gelen kutundaki onay linkine tıkla.'
  }
  if (lower.includes('user already registered')) {
    return 'Bu e-posta adresiyle zaten bir hesap var. Giriş Yap sekmesini dene.'
  }
  if (lower.includes('should be different from the old password')) {
    return 'Yeni şifren mevcut şifrenle aynı olamaz.'
  }
  if (lower.includes('current password') && (lower.includes('invalid') || lower.includes('incorrect'))) {
    return 'Mevcut şifren hatalı.'
  }
  if (lower.includes('password should be at least')) {
    return `Şifren en az ${SIFRE_MIN_UZUNLUK} karakter olmalıdır.`
  }
  if (lower.includes('weak') && lower.includes('password')) {
    return 'Bu şifre çok zayıf veya kolay tahmin edilebilir. Daha güçlü bir şifre seç.'
  }
  if (lower.includes('for security purposes')) {
    return 'Güvenlik nedeniyle yeni bir bağlantı istemeden önce biraz beklemen gerekiyor.'
  }
  if (lower.includes('rate limit')) {
    return 'Çok fazla deneme yapıldı. Lütfen birkaç dakika sonra tekrar dene.'
  }
  if (lower.includes('reauthentication')) {
    return 'Güvenlik için çıkış yapıp tekrar giriş yaptıktan sonra şifreni değiştirebilirsin.'
  }
  if (lower.includes('auth session missing') || lower.includes('session_not_found')) {
    return 'Oturum bulunamadı veya süresi doldu. Lütfen yeni bir şifre sıfırlama bağlantısı iste.'
  }
  if (lower.includes('provider is not enabled') || lower.includes('unsupported provider')) {
    return 'Google ile giriş henüz etkinleştirilmedi. Şimdilik e-posta ve şifreyle giriş yapabilirsin.'
  }
  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('load failed')
  ) {
    return 'İnternet bağlantısı koptu veya sunucuya ulaşılamadı. Lütfen bağlantını kontrol edip tekrar dene.'
  }
  return message || 'İşlem sırasında beklenmeyen bir hata oluştu.'
}

/**
 * E-posta bağlantısından dönüldüğünde yalnızca URL'deki hata parametrelerini (örn. otp_expired) okur.
 * N1 Güvenlik Kuralı: "Yeni Şifreni Belirle" ekranı ASLA ham URL #type=recovery parametresiyle açılmaz;
 * yalnızca Supabase Auth sunucusunun doğruladığı gerçek PASSWORD_RECOVERY olayıyla açılır.
 */
export function authUrlDonusunuOku() {
  if (typeof window === 'undefined') return { hata: '' }
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const sorgu = new URLSearchParams(window.location.search)
  const al = (anahtar) => hash.get(anahtar) || sorgu.get(anahtar) || ''

  const hataKodu = al('error_code')
  const hataAciklamasi = al('error_description')
  let hata = ''

  if (hataKodu === 'otp_expired') {
    hata =
      'Bu bağlantının süresi dolmuş veya daha önce kullanılmış. Lütfen "Şifremi unuttum" ile yeni bir bağlantı iste.'
  } else if (hataKodu || al('error')) {
    const hamAciklama = hataAciklamasi.replace(/\+/g, ' ')
    const ceviri = authHatasiniTurkcelestir(hamAciklama)
    hata =
      hamAciklama && ceviri !== hamAciklama
        ? ceviri
        : 'Bağlantı doğrulanamadı veya süresi doldu. Lütfen tekrar dene.'
  }

  return { hata }
}

// URL'deki hata parametrelerini veya jetonsuz sahte #type=recovery eklerini temizler
export function authUrlHatasiniTemizle() {
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  const silinecek = ['error', 'error_code', 'error_description']
  let degisti = false
  silinecek.forEach((k) => {
    if (url.searchParams.has(k)) {
      url.searchParams.delete(k)
      degisti = true
    }
  })
  if (url.hash) {
    const hashParams = new URLSearchParams(url.hash.replace(/^#/, ''))
    const sahteKurtarma =
      hashParams.get('type') === 'recovery' && !hashParams.get('access_token')
    if (/error(_code|_description)?=/.test(url.hash) || sahteKurtarma) {
      url.hash = ''
      degisti = true
    }
  }
  if (degisti) {
    window.history.replaceState(window.history.state, '', url.toString())
  }
}

export function sifreDogrula(yeniSifre, tekrar) {
  if (!yeniSifre || yeniSifre.length < SIFRE_MIN_UZUNLUK) {
    return `Yeni şifren en az ${SIFRE_MIN_UZUNLUK} karakter olmalıdır.`
  }
  if (yeniSifre.length > 72) {
    return 'Şifren en fazla 72 karakter olabilir.'
  }
  if (yeniSifre !== tekrar) {
    return 'Girdiğin iki şifre birbiriyle eşleşmiyor.'
  }
  return ''
}
