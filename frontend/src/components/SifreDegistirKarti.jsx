import { useState } from 'react'
import { Eye, EyeOff, KeyRound, Loader2 } from 'lucide-react'
import { supabase } from '../supabaseClient'
import { SIFRE_MIN_UZUNLUK, authHatasiniTurkcelestir, sifreDogrula } from '../authYardimcilari'

/**
 * Ayarlar sekmesindeki "Şifreyi Değiştir" kartı.
 * E-posta/şifreyle kayıtlı hesaplarda önce mevcut şifre doğrulanır (açık bırakılmış bir
 * cihazda başkasının şifreyi değiştirmesini engellemek için). Google ile giriş yapmış ve
 * hiç şifresi olmayan hesaplarda ise doğrudan yeni şifre belirlenebilir.
 */
export default function SifreDegistirKarti({ email, sifreliHesap, onBasarili }) {
  const [acik, setAcik] = useState(false)
  const [mevcutSifre, setMevcutSifre] = useState('')
  const [yeniSifre, setYeniSifre] = useState('')
  const [tekrar, setTekrar] = useState('')
  const [goster, setGoster] = useState(false)
  const [yukleniyor, setYukleniyor] = useState(false)
  const [hata, setHata] = useState('')

  const sifirla = () => {
    setMevcutSifre('')
    setYeniSifre('')
    setTekrar('')
    setGoster(false)
    setHata('')
  }

  const kaydet = async (e) => {
    e.preventDefault()
    setHata('')

    const dogrulamaHatasi = sifreDogrula(yeniSifre, tekrar)
    if (dogrulamaHatasi) {
      setHata(dogrulamaHatasi)
      return
    }
    if (sifreliHesap && !mevcutSifre) {
      setHata('Lütfen mevcut şifreni gir.')
      return
    }
    if (sifreliHesap && mevcutSifre === yeniSifre) {
      setHata('Yeni şifren mevcut şifrenle aynı olamaz.')
      return
    }

    setYukleniyor(true)
    try {
      if (sifreliHesap) {
        const { error: dogrulamaHata } = await supabase.auth.signInWithPassword({
          email,
          password: mevcutSifre,
        })
        if (dogrulamaHata) {
          const mesaj = (dogrulamaHata.message || '').toLowerCase()
          throw new Error(
            mesaj.includes('invalid login credentials')
              ? 'Mevcut şifren hatalı.'
              : authHatasiniTurkcelestir(dogrulamaHata.message)
          )
        }
      }

      const { error } = await supabase.auth.updateUser(
        sifreliHesap
          ? { password: yeniSifre, current_password: mevcutSifre }
          : { password: yeniSifre }
      )
      if (error) throw new Error(authHatasiniTurkcelestir(error.message))

      sifirla()
      setAcik(false)
      onBasarili?.()
    } catch (err) {
      setHata(err.message || 'Şifre değiştirilemedi. Lütfen tekrar dene.')
    } finally {
      setYukleniyor(false)
    }
  }

  if (!acik) {
    return (
      <button
        type="button"
        onClick={() => setAcik(true)}
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition hover:opacity-90"
        style={{
          borderColor: 'var(--line)',
          backgroundColor: 'var(--surface-subtle)',
          color: 'var(--text)',
        }}
      >
        <KeyRound className="h-3.5 w-3.5" style={{ color: 'var(--c1)' }} />
        {sifreliHesap ? 'Şifreyi Değiştir' : 'Şifre Belirle'}
      </button>
    )
  }

  const alanlar = [
    ...(sifreliHesap
      ? [
          {
            id: 'mevcut-sifre',
            etiket: 'Mevcut Şifre',
            deger: mevcutSifre,
            setter: setMevcutSifre,
            autoComplete: 'current-password',
          },
        ]
      : []),
    {
      id: 'ayar-yeni-sifre',
      etiket: 'Yeni Şifre',
      deger: yeniSifre,
      setter: setYeniSifre,
      autoComplete: 'new-password',
    },
    {
      id: 'ayar-yeni-sifre-tekrar',
      etiket: 'Yeni Şifre (Tekrar)',
      deger: tekrar,
      setter: setTekrar,
      autoComplete: 'new-password',
    },
  ]

  return (
    <form
      onSubmit={kaydet}
      className="space-y-3 rounded-xl border p-3.5"
      style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-subtle)' }}
    >
      <div className="flex items-center justify-between">
        <p
          className="flex items-center gap-1.5 text-xs font-bold"
          style={{ color: 'var(--text)' }}
        >
          <KeyRound className="h-3.5 w-3.5" style={{ color: 'var(--c1)' }} />
          {sifreliHesap ? 'Şifreyi Değiştir' : 'Şifre Belirle'}
        </p>
        <button
          type="button"
          onClick={() => setGoster((v) => !v)}
          aria-label={goster ? 'Şifreleri gizle' : 'Şifreleri göster'}
          className="cursor-pointer rounded p-1"
          style={{ color: 'var(--muted)' }}
        >
          {goster ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
        </button>
      </div>

      {alanlar.map((alan) => (
        <div key={alan.id}>
          <label
            htmlFor={alan.id}
            className="mb-1 block text-[11px] font-semibold"
            style={{ color: 'var(--muted)' }}
          >
            {alan.etiket}
          </label>
          <input
            id={alan.id}
            type={goster ? 'text' : 'password'}
            required
            minLength={alan.id === 'mevcut-sifre' ? 1 : SIFRE_MIN_UZUNLUK}
            maxLength={72}
            autoComplete={alan.autoComplete}
            value={alan.deger}
            onChange={(e) => alan.setter(e.target.value)}
            className="au-input w-full rounded-lg px-3 py-2 text-sm"
          />
        </div>
      ))}

      {hata && (
        <div
          role="alert"
          className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs font-medium"
          style={{ color: 'var(--alert-rose-text)' }}
        >
          {hata}
        </div>
      )}

      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={() => {
            sifirla()
            setAcik(false)
          }}
          className="cursor-pointer rounded-lg px-3 py-2 text-xs font-semibold transition hover:underline"
          style={{ color: 'var(--muted)' }}
        >
          Vazgeç
        </button>
        <button
          type="submit"
          disabled={yukleniyor}
          className="au-btn-primary inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-60"
        >
          {yukleniyor && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          Kaydet
        </button>
      </div>
    </form>
  )
}
