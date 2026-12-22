import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarPlus, Clock, Coffee, Download, X } from 'lucide-react'
import { icsDosyasiIndir, icsIcerigiOlustur } from '../icsGenerator'

const HIZLI_SAATLER = [
  { etiket: 'Sabah 09:00', deger: '09:00' },
  { etiket: 'Öğle 14:00', deger: '14:00' },
  { etiket: 'Akşam 19:00', deger: '19:00' },
  { etiket: 'Gece 21:00', deger: '21:00' },
]

const KISA_MOLALAR = [5, 10, 15, 20]
const UZUN_MOLALAR = [20, 30, 45, 60]

const ODAKLANABILIR_SECICI =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export default function TakvimIndirModal({ plan, acik, onKapat }) {
  const [baslangicSaati, setBaslangicSaati] = useState('19:00')
  const [kisaMolaDk, setKisaMolaDk] = useState(10)
  const [uzunMolaDk, setUzunMolaDk] = useState(30)
  const [uzunBloklariBol, setUzunBloklariBol] = useState(true)
  const [tamamlananlariAtla, setTamamlananlariAtla] = useState(true)
  const [hata, setHata] = useState('')

  const dialogRef = useRef(null)
  const kapatButonRef = useRef(null)
  const onKapatRef = useRef(onKapat)
  useEffect(() => {
    onKapatRef.current = onKapat
  }, [onKapat])

  // Klavye erişilebilirliği: YALNIZCA pencere açıldığında odağı alır (sayaç her saniye işlese bile odağı çalmaz)
  useEffect(() => {
    if (!acik) return

    const oncekiOdak = document.activeElement
    kapatButonRef.current?.focus()

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onKapatRef.current?.()
        return
      }

      if (e.key === 'Tab' && dialogRef.current) {
        const odaklanabilirler = Array.from(
          dialogRef.current.querySelectorAll(ODAKLANABILIR_SECICI)
        )
        if (odaklanabilirler.length === 0) return

        const ilk = odaklanabilirler[0]
        const son = odaklanabilirler[odaklanabilirler.length - 1]

        if (e.shiftKey && document.activeElement === ilk) {
          e.preventDefault()
          son.focus()
        } else if (!e.shiftKey && document.activeElement === son) {
          e.preventDefault()
          ilk.focus()
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      if (oncekiOdak && typeof oncekiOdak.focus === 'function') {
        oncekiOdak.focus()
      }
    }
  }, [acik])

  const onizleme = useMemo(() => {
    if (!plan || !acik) return { etkinlikSayisi: 0 }
    return icsIcerigiOlustur(plan, {
      baslangicSaati,
      kisaMolaDk,
      uzunMolaDk,
      uzunBloklariBol,
      tamamlananlariAtla,
    })
  }, [plan, acik, baslangicSaati, kisaMolaDk, uzunMolaDk, uzunBloklariBol, tamamlananlariAtla])

  if (!acik || !plan) return null

  const handleIndir = () => {
    setHata('')
    try {
      icsDosyasiIndir(plan, {
        baslangicSaati,
        kisaMolaDk,
        uzunMolaDk,
        uzunBloklariBol,
        tamamlananlariAtla,
      })
      onKapat()
    } catch (err) {
      setHata(err.message || 'Takvim dosyası oluşturulamadı.')
    }
  }

  const seciliStil = {
    backgroundColor: 'color-mix(in srgb, var(--c1) 18%, var(--surface))',
    borderColor: 'color-mix(in srgb, var(--c1) 50%, transparent)',
    color: 'var(--text)',
  }

  const normalStil = {
    backgroundColor: 'var(--surface-subtle)',
    borderColor: 'var(--line)',
    color: 'var(--muted)',
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onKapat}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="takvim-indir-baslik"
        className="au-card au-shine max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl rounded-b-none p-5 shadow-2xl sm:rounded-2xl sm:p-6"
        style={{
          backgroundColor: 'var(--surface-solid)',
          paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom, 0px))',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-10 w-10 items-center justify-center rounded-xl"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--c1) 15%, transparent)',
                color: 'var(--c1)',
              }}
            >
              <CalendarPlus className="h-5 w-5" />
            </div>
            <div>
              <h3
                id="takvim-indir-baslik"
                className="text-base font-bold"
                style={{ color: 'var(--text)' }}
              >
                Takvime Aktar (.ics)
              </h3>
              <p className="text-xs" style={{ color: 'var(--muted)' }}>
                Google Calendar, Apple Takvim ve Outlook uyumlu
              </p>
            </div>
          </div>

          <button
            ref={kapatButonRef}
            type="button"
            onClick={onKapat}
            aria-label="Takvime aktar penceresini kapat"
            className="cursor-pointer rounded-lg p-1.5 transition hover:opacity-80 focus:outline-none focus:ring-2"
            style={{ color: 'var(--muted)' }}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4">
          {/* Günlük Başlangıç Saati */}
          <div>
            <label
              htmlFor="ics-baslangic-saati"
              className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold"
              style={{ color: 'var(--muted)' }}
            >
              <Clock className="h-3.5 w-3.5" style={{ color: 'var(--c1)' }} />
              Günlük Çalışmaya Başlama Saati
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                id="ics-baslangic-saati"
                type="time"
                value={baslangicSaati}
                onChange={(e) => setBaslangicSaati(e.target.value)}
                className="au-input rounded-xl px-3 py-2 text-sm font-semibold"
              />
              <div className="flex flex-wrap gap-1.5">
                {HIZLI_SAATLER.map((s) => (
                  <button
                    key={s.deger}
                    type="button"
                    onClick={() => setBaslangicSaati(s.deger)}
                    className="cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition"
                    style={baslangicSaati === s.deger ? seciliStil : normalStil}
                  >
                    {s.etiket}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Kısa Pomodoro Molası */}
          <div>
            <label
              className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold"
              style={{ color: 'var(--muted)' }}
            >
              <Coffee className="h-3.5 w-3.5" style={{ color: 'var(--c1)' }} />
              Seanslar Arası Kısa Mola
            </label>
            <div className="grid grid-cols-4 gap-2">
              {KISA_MOLALAR.map((dk) => (
                <button
                  key={dk}
                  type="button"
                  onClick={() => setKisaMolaDk(dk)}
                  className="cursor-pointer rounded-xl border py-2 text-xs font-semibold transition"
                  style={kisaMolaDk === dk ? seciliStil : normalStil}
                >
                  {dk} dk
                </button>
              ))}
            </div>
          </div>

          {/* Uzun Mola */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-semibold" style={{ color: 'var(--muted)' }}>
                Uzun Saatler İçin Uzun Mola
              </label>
              <span className="text-[11px]" style={{ color: 'var(--muted)' }}>
                Her ~90 dk çalışmadan sonra otomatik verilir
              </span>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {UZUN_MOLALAR.map((dk) => (
                <button
                  key={dk}
                  type="button"
                  onClick={() => setUzunMolaDk(dk)}
                  className="cursor-pointer rounded-xl border py-2 text-xs font-semibold transition"
                  style={uzunMolaDk === dk ? seciliStil : normalStil}
                >
                  {dk} dk
                </button>
              ))}
            </div>
          </div>

          {/* Pomodoro Seçenekleri */}
          <div
            className="space-y-2 rounded-xl border p-3.5 text-xs"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--line)',
            }}
          >
            <label className="flex cursor-pointer items-center gap-2.5">
              <input
                type="checkbox"
                checked={uzunBloklariBol}
                onChange={(e) => setUzunBloklariBol(e.target.checked)}
                className="h-4 w-4 rounded"
                style={{ accentColor: 'var(--c1)' }}
              />
              <span>
                <strong>70+ dk uzun dersleri iki Pomodoro seansına böl</strong> (araya kısa mola
                ekler)
              </span>
            </label>

            <label className="flex cursor-pointer items-center gap-2.5">
              <input
                type="checkbox"
                checked={tamamlananlariAtla}
                onChange={(e) => setTamamlananlariAtla(e.target.checked)}
                className="h-4 w-4 rounded"
                style={{ accentColor: 'var(--c1)' }}
              />
              <span>Tamamladığım (tik attığım) görevleri takvime ekleme</span>
            </label>
          </div>

          {/* Önizleme Bilgi Kutusu */}
          <div
            className="rounded-xl border px-3.5 py-2.5 text-xs"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--c1) 12%, transparent)',
              borderColor: 'color-mix(in srgb, var(--c1) 28%, transparent)',
              color: 'var(--text)',
            }}
          >
            Toplam <strong>{onizleme.etkinlikSayisi} çalışma seansı</strong> (15 dk öncesi
            hatırlatma bildirimiyle) takvim dosyası olarak indirilecek.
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

          <button
            type="button"
            onClick={handleIndir}
            disabled={onizleme.etkinlikSayisi === 0}
            className="au-btn-primary flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            Takvim Dosyasını İndir (.ics)
          </button>
        </div>
      </div>
    </div>
  )
}
