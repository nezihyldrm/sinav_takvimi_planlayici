import { useState } from 'react'
import { ArrowLeft, KeyRound, Loader2, Lock, Mail, Moon, Palette, Sparkles, Sun } from 'lucide-react'
import { supabase } from '../supabaseClient'
import { AURORA_PALETLERI, okunakliDersMetinRengi } from '../theme'
import {
  GOOGLE_GIRIS_AKTIF,
  SIFRE_MIN_UZUNLUK,
  authHatasiniTurkcelestir,
} from '../authYardimcilari'

function GoogleLogo() {
  return (
    <svg viewBox="0 0 48 48" className="h-4 w-4" aria-hidden="true">
      <path
        fill="#FFC107"
        d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"
      />
      <path
        fill="#FF3D00"
        d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"
      />
    </svg>
  )
}

export default function AuthScreen({
  tema,
  onTemaDegistir,
  paletId,
  onPaletSec,
  baslangicHatasi = '',
}) {
  const [mod, setMod] = useState('giris') // 'giris' | 'kayit' | 'sifremi-unuttum'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [yukleniyor, setYukleniyor] = useState(false)
  const [googleYukleniyor, setGoogleYukleniyor] = useState(false)
  const [hata, setHata] = useState(baslangicHatasi)
  const [bilgi, setBilgi] = useState('')
  const [paletAcik, setPaletAcik] = useState(false)

  const modDegistir = (yeniMod) => {
    setMod(yeniMod)
    setHata('')
    setBilgi('')
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setHata('')
    setBilgi('')
    setYukleniyor(true)

    try {
      if (mod === 'sifremi-unuttum') {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: window.location.origin,
        })
        if (error) throw error
        // Güvenlik gereği hesabın var olup olmadığını açığa vurmayan nötr mesaj
        setBilgi(
          'Bu e-posta adresiyle kayıtlı bir hesap varsa şifre sıfırlama bağlantısı gönderildi. Gelen kutunu ve gereksiz (spam) klasörünü kontrol et; bağlantıya tıklayınca yeni şifreni belirleyebilirsin.'
        )
      } else if (mod === 'giris') {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        })
        if (error) throw error
      } else {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
        })
        if (error) throw error

        if (Array.isArray(data?.user?.identities) && data.user.identities.length === 0) {
          setBilgi(
            'Bu e-posta adresiyle zaten bir hesap kayıtlı olabilir. Hesabın varsa Giriş Yap sekmesini dene; yeni kayıt olduysan e-posta kutunu kontrol et.'
          )
          setMod('giris')
          setPassword('')
        } else if (!data.session) {
          setBilgi(
            'Kayıt isteği alındı! E-posta kutuna gelen doğrulama bağlantısına tıkladıktan sonra giriş yapabilirsin (zaten hesabın varsa doğrudan Giriş Yap sekmesini kullan).'
          )
          setMod('giris')
          setPassword('')
        }
      }
    } catch (err) {
      setHata(authHatasiniTurkcelestir(err.message))
    } finally {
      setYukleniyor(false)
    }
  }

  const googleIleGiris = async () => {
    setHata('')
    setBilgi('')
    setGoogleYukleniyor(true)
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin },
      })
      if (error) throw error
      // Başarılıysa tarayıcı Google giriş sayfasına yönlenir
    } catch (err) {
      setHata(authHatasiniTurkcelestir(err.message))
      setGoogleYukleniyor(false)
    }
  }

  const sifreSifirlamaModu = mod === 'sifremi-unuttum'

  const sekmeStil = (aktif) =>
    aktif
      ? {
          backgroundColor: 'color-mix(in srgb, var(--c1) 16%, var(--surface))',
          border: '1px solid color-mix(in srgb, var(--c1) 32%, transparent)',
          color: 'var(--text)',
        }
      : { border: '1px solid transparent', color: 'var(--muted)' }

  return (
    <div className="relative flex min-h-[100dvh] items-center justify-center px-4 pt-16 pb-10 sm:py-12">
      {/* Aurora v2 Arka Plan Işık Küreleri */}
      <div className="au-ambient">
        <i className="orb orb-1" />
        <i className="orb orb-2" />
        <i className="orb orb-3" />
      </div>

      {/* Sağ Üst Tema & Palet Kontrolleri */}
      <div className="fixed top-4 right-4 z-30 flex items-center gap-2">
        <div className="relative">
          <button
            type="button"
            onClick={() => setPaletAcik((v) => !v)}
            aria-label="Renk paleti seç"
            title="Renk paleti"
            className="au-card flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl transition hover:opacity-90"
          >
            <Palette className="h-4 w-4" style={{ color: 'var(--c1)' }} />
          </button>

          {paletAcik && (
            <div
              className="au-card absolute top-full right-0 mt-2 w-48 p-2 text-xs"
              style={{ backgroundColor: 'var(--surface-solid)' }}
            >
              {AURORA_PALETLERI.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    onPaletSec(p.id)
                    setPaletAcik(false)
                  }}
                  className="flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 font-semibold transition"
                  style={{
                    backgroundColor:
                      paletId === p.id
                        ? 'color-mix(in srgb, var(--c1) 14%, transparent)'
                        : 'transparent',
                  }}
                >
                  <span>{p.ad}</span>
                  <span className="flex">
                    {p.renkler.slice(0, 3).map((hex) => (
                      <i
                        key={hex}
                        className="-ml-1 inline-block h-3.5 w-3.5 rounded-full border"
                        style={{ backgroundColor: hex, borderColor: 'var(--surface-solid)' }}
                      />
                    ))}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onTemaDegistir}
          aria-label="Açık / Koyu mod değiştir"
          title={tema === 'dark' ? 'Açık moda geç' : 'Koyu moda geç'}
          className="au-card flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl transition hover:opacity-90"
        >
          {tema === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </div>

      <div className="relative z-10 w-full max-w-md">
        {/* Logo ve Başlık */}
        <div className="mb-6 text-center">
          <div
            className="mx-auto mb-3.5 h-11 w-11 rounded-2xl"
            style={{
              background: 'linear-gradient(135deg, var(--c1), var(--c2))',
              boxShadow: '0 8px 24px -6px color-mix(in srgb, var(--c1) 60%, transparent)',
            }}
          />
          <h1 className="text-2xl font-bold tracking-tight" style={{ color: 'var(--text)' }}>
            Sınav Takvimi Planlayıcı
          </h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>
            Yapay zeka destekli kişisel Pomodoro çalışma programın
          </p>
        </div>

        {/* Aurora v2 Cam Kart */}
        <div className="au-card au-shine p-5 sm:p-6">
          {sifreSifirlamaModu ? (
            <div className="mb-5">
              <button
                type="button"
                onClick={() => modDegistir('giris')}
                className="mb-3 inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold transition hover:underline"
                style={{ color: 'var(--muted)' }}
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Girişe dön
              </button>
              <h2
                className="flex items-center gap-2 text-base font-bold"
                style={{ color: 'var(--text)' }}
              >
                <KeyRound className="h-4 w-4" style={{ color: 'var(--c1)' }} />
                Şifreni Sıfırla
              </h2>
              <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--muted)' }}>
                Hesabına kayıtlı e-posta adresini yaz; sana yeni şifre belirleyebileceğin bir
                bağlantı gönderelim.
              </p>
            </div>
          ) : (
            <div
              className="mb-5 grid grid-cols-2 gap-1 rounded-xl p-1"
              style={{ backgroundColor: 'var(--surface-subtle)' }}
            >
              <button
                type="button"
                onClick={() => {
                  setMod('giris')
                  setHata('')
                }}
                className="cursor-pointer rounded-lg py-2 text-sm font-semibold transition"
                style={sekmeStil(mod === 'giris')}
              >
                Giriş Yap
              </button>
              <button
                type="button"
                onClick={() => modDegistir('kayit')}
                className="cursor-pointer rounded-lg py-2 text-sm font-semibold transition"
                style={sekmeStil(mod === 'kayit')}
              >
                Kayıt Ol
              </button>
            </div>
          )}

          {mod === 'kayit' && (
            <div
              className="mb-4 flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--c1) 12%, transparent)',
                borderColor: 'color-mix(in srgb, var(--c1) 28%, transparent)',
                color: 'var(--text)',
              }}
            >
              <Sparkles className="h-4 w-4 shrink-0" style={{ color: 'var(--c1)' }} />
              <span>Her hafta yenilenen 10 ücretsiz AI planlama kredisi!</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="auth-email"
                className="mb-1.5 block text-xs font-semibold"
                style={{ color: 'var(--muted)' }}
              >
                E-posta Adresi
              </label>
              <div className="relative">
                <Mail
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
                  style={{ color: 'var(--muted)' }}
                />
                <input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="ornek@ogrenci.edu.tr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="au-input w-full rounded-xl py-2.5 pr-3 pl-9 text-sm"
                />
              </div>
            </div>

            {!sifreSifirlamaModu && (
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-semibold"
                    style={{ color: 'var(--muted)' }}
                  >
                    Şifre
                  </label>
                  {mod === 'giris' && (
                    <button
                      type="button"
                      onClick={() => modDegistir('sifremi-unuttum')}
                      className="cursor-pointer text-xs font-semibold transition hover:underline"
                      style={{ color: okunakliDersMetinRengi('var(--c1)') }}
                    >
                      Şifremi unuttum
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock
                    className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
                    style={{ color: 'var(--muted)' }}
                  />
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={SIFRE_MIN_UZUNLUK}
                    autoComplete={mod === 'giris' ? 'current-password' : 'new-password'}
                    placeholder={`En az ${SIFRE_MIN_UZUNLUK} karakter`}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="au-input w-full rounded-xl py-2.5 pr-3 pl-9 text-sm"
                  />
                </div>
              </div>
            )}

            {hata && (
              <div
                role="alert"
                className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-medium"
                style={{ color: 'var(--alert-rose-text)' }}
              >
                {hata}
              </div>
            )}

            {bilgi && (
              <div
                role="status"
                className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs font-medium"
                style={{ color: 'var(--alert-emerald-text)' }}
              >
                {bilgi}
              </div>
            )}

            <button
              type="submit"
              disabled={yukleniyor || googleYukleniyor}
              className="au-btn-primary flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60"
            >
              {yukleniyor ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {sifreSifirlamaModu
                    ? 'Bağlantı Gönderiliyor...'
                    : mod === 'giris'
                      ? 'Giriş Yapılıyor...'
                      : 'Hesap Oluşturuluyor...'}
                </>
              ) : sifreSifirlamaModu ? (
                'Sıfırlama Bağlantısı Gönder'
              ) : mod === 'giris' ? (
                'Giriş Yap'
              ) : (
                'Ücretsiz Hesap Oluştur'
              )}
            </button>
          </form>

          {GOOGLE_GIRIS_AKTIF && !sifreSifirlamaModu && (
            <>
              <div className="my-4 flex items-center gap-3">
                <span className="h-px flex-1" style={{ backgroundColor: 'var(--line)' }} />
                <span className="text-[11px] font-semibold" style={{ color: 'var(--muted)' }}>
                  veya
                </span>
                <span className="h-px flex-1" style={{ backgroundColor: 'var(--line)' }} />
              </div>
              <button
                type="button"
                onClick={googleIleGiris}
                disabled={yukleniyor || googleYukleniyor}
                className="flex w-full cursor-pointer items-center justify-center gap-2.5 rounded-xl border px-4 py-2.5 text-sm font-semibold transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                style={{
                  borderColor: 'var(--line)',
                  backgroundColor: 'var(--surface-subtle)',
                  color: 'var(--text)',
                }}
              >
                {googleYukleniyor ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <GoogleLogo />
                )}
                Google ile devam et
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
