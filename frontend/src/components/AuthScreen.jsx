import { useState } from 'react'
import { Loader2, Lock, Mail, Moon, Palette, Sparkles, Sun } from 'lucide-react'
import { supabase } from '../supabaseClient'
import { AURORA_PALETLERI } from '../theme'

function translateAuthError(message) {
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
  if (lower.includes('password should be at least')) {
    return 'Şifren en az 6 karakter olmalıdır.'
  }
  if (lower.includes('rate limit')) {
    return 'Çok fazla deneme yapıldı. Lütfen birkaç dakika sonra tekrar dene.'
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

export default function AuthScreen({ tema, onTemaDegistir, paletId, onPaletSec }) {
  const [mod, setMod] = useState('giris') // 'giris' | 'kayit'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [yukleniyor, setYukleniyor] = useState(false)
  const [hata, setHata] = useState('')
  const [bilgi, setBilgi] = useState('')
  const [paletAcik, setPaletAcik] = useState(false)

  const handleSubmit = async (e) => {
    e.preventDefault()
    setHata('')
    setBilgi('')
    setYukleniyor(true)

    try {
      if (mod === 'giris') {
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
      setHata(translateAuthError(err.message))
    } finally {
      setYukleniyor(false)
    }
  }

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
          {/* Sekmeler */}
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
              style={
                mod === 'giris'
                  ? {
                      backgroundColor: 'color-mix(in srgb, var(--c1) 16%, var(--surface))',
                      border: '1px solid color-mix(in srgb, var(--c1) 32%, transparent)',
                      color: 'var(--text)',
                    }
                  : { border: '1px solid transparent', color: 'var(--muted)' }
              }
            >
              Giriş Yap
            </button>
            <button
              type="button"
              onClick={() => {
                setMod('kayit')
                setHata('')
                setBilgi('')
              }}
              className="cursor-pointer rounded-lg py-2 text-sm font-semibold transition"
              style={
                mod === 'kayit'
                  ? {
                      backgroundColor: 'color-mix(in srgb, var(--c1) 16%, var(--surface))',
                      border: '1px solid color-mix(in srgb, var(--c1) 32%, transparent)',
                      color: 'var(--text)',
                    }
                  : { border: '1px solid transparent', color: 'var(--muted)' }
              }
            >
              Kayıt Ol
            </button>
          </div>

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

            <div>
              <label
                htmlFor="auth-password"
                className="mb-1.5 block text-xs font-semibold"
                style={{ color: 'var(--muted)' }}
              >
                Şifre
              </label>
              <div className="relative">
                <Lock
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
                  style={{ color: 'var(--muted)' }}
                />
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={6}
                  autoComplete={mod === 'giris' ? 'current-password' : 'new-password'}
                  placeholder="En az 6 karakter"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="au-input w-full rounded-xl py-2.5 pr-3 pl-9 text-sm"
                />
              </div>
            </div>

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
              disabled={yukleniyor}
              className="au-btn-primary flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60"
            >
              {yukleniyor ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {mod === 'giris' ? 'Giriş Yapılıyor...' : 'Hesap Oluşturuluyor...'}
                </>
              ) : mod === 'giris' ? (
                'Giriş Yap'
              ) : (
                'Ücretsiz Hesap Oluştur'
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}
