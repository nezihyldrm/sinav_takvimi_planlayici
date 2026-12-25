import { useState } from 'react'
import { Eye, EyeOff, KeyRound, Loader2, Lock, LogOut } from 'lucide-react'
import { supabase } from '../supabaseClient'
import { SIFRE_MIN_UZUNLUK, authHatasiniTurkcelestir, sifreDogrula } from '../authYardimcilari'

/**
 * E-postadaki "Şifremi sıfırla" bağlantısına tıklayan kullanıcıya gösterilen
 * yeni şifre belirleme ekranı (Supabase PASSWORD_RECOVERY oturumu).
 */
export default function SifreYenileEkrani({ email, onTamamlandi }) {
  const [yeniSifre, setYeniSifre] = useState('')
  const [tekrar, setTekrar] = useState('')
  const [goster, setGoster] = useState(false)
  const [yukleniyor, setYukleniyor] = useState(false)
  const [hata, setHata] = useState('')

  const kaydet = async (e) => {
    e.preventDefault()
    setHata('')
    const dogrulamaHatasi = sifreDogrula(yeniSifre, tekrar)
    if (dogrulamaHatasi) {
      setHata(dogrulamaHatasi)
      return
    }

    setYukleniyor(true)
    try {
      const { error } = await supabase.auth.updateUser({ password: yeniSifre })
      if (error) throw error
      onTamamlandi()
    } catch (err) {
      setHata(authHatasiniTurkcelestir(err.message))
      setYukleniyor(false)
    }
  }

  return (
    <div className="relative flex min-h-[100dvh] items-center justify-center px-4 py-12">
      <div className="au-ambient">
        <i className="orb orb-1" />
        <i className="orb orb-2" />
        <i className="orb orb-3" />
      </div>

      <div className="relative z-10 w-full max-w-md">
        <div className="au-card au-shine p-5 sm:p-6">
          <h1
            className="flex items-center gap-2 text-lg font-bold tracking-tight"
            style={{ color: 'var(--text)' }}
          >
            <KeyRound className="h-5 w-5" style={{ color: 'var(--c1)' }} />
            Yeni Şifreni Belirle
          </h1>
          <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--muted)' }}>
            {email ? (
              <>
                <strong style={{ color: 'var(--text)' }}>{email}</strong> hesabın için yeni bir
                şifre seç. Kaydettikten sonra doğrudan planlarına yönlendirileceksin.
              </>
            ) : (
              'Hesabın için yeni bir şifre seç.'
            )}
          </p>

          <form onSubmit={kaydet} className="mt-5 space-y-4">
            {[
              {
                id: 'yeni-sifre',
                etiket: 'Yeni Şifre',
                deger: yeniSifre,
                setter: setYeniSifre,
              },
              {
                id: 'yeni-sifre-tekrar',
                etiket: 'Yeni Şifre (Tekrar)',
                deger: tekrar,
                setter: setTekrar,
              },
            ].map((alan) => (
              <div key={alan.id}>
                <label
                  htmlFor={alan.id}
                  className="mb-1.5 block text-xs font-semibold"
                  style={{ color: 'var(--muted)' }}
                >
                  {alan.etiket}
                </label>
                <div className="relative">
                  <Lock
                    className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
                    style={{ color: 'var(--muted)' }}
                  />
                  <input
                    id={alan.id}
                    type={goster ? 'text' : 'password'}
                    required
                    minLength={SIFRE_MIN_UZUNLUK}
                    maxLength={72}
                    autoComplete="new-password"
                    placeholder={`En az ${SIFRE_MIN_UZUNLUK} karakter`}
                    value={alan.deger}
                    onChange={(e) => alan.setter(e.target.value)}
                    className="au-input w-full rounded-xl py-2.5 pr-10 pl-9 text-sm"
                  />
                  {alan.id === 'yeni-sifre' && (
                    <button
                      type="button"
                      onClick={() => setGoster((v) => !v)}
                      aria-label={goster ? 'Şifreyi gizle' : 'Şifreyi göster'}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer rounded p-1"
                      style={{ color: 'var(--muted)' }}
                    >
                      {goster ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  )}
                </div>
              </div>
            ))}

            {hata && (
              <div
                role="alert"
                className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-medium"
                style={{ color: 'var(--alert-rose-text)' }}
              >
                {hata}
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
                  Kaydediliyor...
                </>
              ) : (
                'Yeni Şifreyi Kaydet'
              )}
            </button>
          </form>

          <button
            type="button"
            onClick={() => supabase.auth.signOut()}
            className="mt-3 inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition hover:underline"
            style={{ color: 'var(--muted)' }}
          >
            <LogOut className="h-3.5 w-3.5" />
            Vazgeç ve çıkış yap
          </button>
        </div>
      </div>
    </div>
  )
}
