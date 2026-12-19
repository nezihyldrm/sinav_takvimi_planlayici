import { useState } from 'react'
import { Calendar, Loader2, Lock, Mail, Sparkles } from 'lucide-react'
import { supabase } from '../supabaseClient'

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
  return message || 'İşlem sırasında beklenmeyen bir hata oluştu.'
}

export default function AuthScreen() {
  const [mod, setMod] = useState('giris') // 'giris' | 'kayit'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [yukleniyor, setYukleniyor] = useState(false)
  const [hata, setHata] = useState('')
  const [bilgi, setBilgi] = useState('')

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

        // Supabase'te e-posta doğrulaması açıksa oturum hemen başlamaz
        if (!data.session) {
          setBilgi(
            'Kayıt başarılı! E-posta kutuna gelen doğrulama linkine tıkladıktan sonra giriş yapabilirsin.'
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
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-md">
        {/* Logo ve Başlık */}
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-md">
            <Calendar className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold text-slate-900">Sınav Takvimi Planlayıcı</h1>
          <p className="mt-1 text-sm text-slate-500">
            Yapay zeka destekli kişisel Pomodoro çalışma programın
          </p>
        </div>

        {/* Kart */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          {/* Sekmeler */}
          <div className="mb-5 grid grid-cols-2 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => {
                setMod('giris')
                setHata('')
              }}
              className={`rounded-lg py-2 text-sm font-semibold transition ${
                mod === 'giris'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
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
              className={`rounded-lg py-2 text-sm font-semibold transition ${
                mod === 'kayit'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Kayıt Ol
            </button>
          </div>

          {mod === 'kayit' && (
            <div className="mb-4 flex items-center gap-2 rounded-xl border border-indigo-100 bg-indigo-50/70 px-3.5 py-2.5 text-xs font-medium text-indigo-800">
              <Sparkles className="h-4 w-4 shrink-0 text-indigo-600" />
              <span>Yeni üyelere başlangıçta 10 ücretsiz AI planlama kredisi hediye!</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                E-posta Adresi
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="ornek@ogrenci.edu.tr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-3 pl-9 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Şifre
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete={mod === 'giris' ? 'current-password' : 'new-password'}
                  placeholder="En az 6 karakter"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-3 pl-9 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                />
              </div>
            </div>

            {hata && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700">
                {hata}
              </div>
            )}

            {bilgi && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
                {bilgi}
              </div>
            )}

            <button
              type="submit"
              disabled={yukleniyor}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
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
