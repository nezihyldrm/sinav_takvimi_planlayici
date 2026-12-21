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

  // Klavye erişilebilirliği: açılışta odaklama, Escape ile kapatma, Tab odak tuzağı ve kapanışta odağı geri verme
  useEffect(() => {
    if (!acik || !plan) return

    const oncekiOdak = document.activeElement
    kapatButonRef.current?.focus()

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onKapat()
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
  }, [acik, plan, onKapat])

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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs"
      onClick={onKapat}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="takvim-indir-baslik"
        className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <CalendarPlus className="h-5 w-5" />
            </div>
            <div>
              <h3 id="takvim-indir-baslik" className="text-base font-bold text-slate-900">
                Takvime Aktar (.ics)
              </h3>
              <p className="text-xs text-slate-500">
                Google Calendar, Apple Takvim ve Outlook uyumlu
              </p>
            </div>
          </div>

          <button
            ref={kapatButonRef}
            type="button"
            onClick={onKapat}
            aria-label="Takvime aktar penceresini kapat"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4">
          {/* Günlük Başlangıç Saati */}
          <div>
            <label
              htmlFor="ics-baslangic-saati"
              className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700"
            >
              <Clock className="h-3.5 w-3.5 text-indigo-600" />
              Günlük Çalışmaya Başlama Saati
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                id="ics-baslangic-saati"
                type="time"
                value={baslangicSaati}
                onChange={(e) => setBaslangicSaati(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
              />
              <div className="flex flex-wrap gap-1.5">
                {HIZLI_SAATLER.map((s) => (
                  <button
                    key={s.deger}
                    type="button"
                    onClick={() => setBaslangicSaati(s.deger)}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                      baslangicSaati === s.deger
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-700'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {s.etiket}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Kısa Pomodoro Molası */}
          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <Coffee className="h-3.5 w-3.5 text-indigo-600" />
              Seanslar Arası Kısa Mola
            </label>
            <div className="grid grid-cols-4 gap-2">
              {KISA_MOLALAR.map((dk) => (
                <button
                  key={dk}
                  type="button"
                  onClick={() => setKisaMolaDk(dk)}
                  className={`rounded-xl border py-2 text-xs font-semibold transition ${
                    kisaMolaDk === dk
                      ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {dk} dk
                </button>
              ))}
            </div>
          </div>

          {/* Uzun Mola */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-700">
                Uzun Saatler İçin Uzun Mola
              </label>
              <span className="text-[11px] text-slate-400">
                Her ~90 dk çalışmadan sonra otomatik verilir
              </span>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {UZUN_MOLALAR.map((dk) => (
                <button
                  key={dk}
                  type="button"
                  onClick={() => setUzunMolaDk(dk)}
                  className={`rounded-xl border py-2 text-xs font-semibold transition ${
                    uzunMolaDk === dk
                      ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {dk} dk
                </button>
              ))}
            </div>
          </div>

          {/* Pomodoro Seçenekleri */}
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 text-xs">
            <label className="flex cursor-pointer items-center gap-2.5 text-slate-700">
              <input
                type="checkbox"
                checked={uzunBloklariBol}
                onChange={(e) => setUzunBloklariBol(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-indigo-600"
              />
              <span>
                <strong>70+ dk uzun dersleri iki Pomodoro seansına böl</strong> (araya kısa mola
                ekler)
              </span>
            </label>

            <label className="flex cursor-pointer items-center gap-2.5 text-slate-700">
              <input
                type="checkbox"
                checked={tamamlananlariAtla}
                onChange={(e) => setTamamlananlariAtla(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-indigo-600"
              />
              <span>Tamamladığım (tik attığım) görevleri takvime ekleme</span>
            </label>
          </div>

          {/* Önizleme Bilgi Kutusu */}
          <div className="rounded-xl border border-indigo-100 bg-indigo-50/70 px-3.5 py-2.5 text-xs text-indigo-900">
            Toplam <strong>{onizleme.etkinlikSayisi} çalışma seansı</strong> (15 dk öncesi
            hatırlatma bildirimiyle) takvim dosyası olarak indirilecek.
          </div>

          {hata && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700">
              {hata}
            </div>
          )}

          <button
            type="button"
            onClick={handleIndir}
            disabled={onizleme.etkinlikSayisi === 0}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            Takvim Dosyasını İndir (.ics)
          </button>
        </div>
      </div>
    </div>
  )
}
