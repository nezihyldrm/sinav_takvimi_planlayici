import {
  Check,
  CheckCircle2,
  Pause,
  Play,
  RotateCcw,
  Settings2,
  SkipForward,
} from 'lucide-react'
import { PomodoroNoktalari } from './PomodoroKart'
import { usePomoKalanSn } from '../pomoSayacMotoru'
import { okunakliDersMetinRengi } from '../theme'
import {
  POMODORO_ASAMA_ETIKETLERI,
  pomodoroToplamHesapla,
  sureFormatla,
} from '../pomodoroUtils'

export default function PomodoroSekmesi({
  aktifGorev,
  siradakiGorevler,
  dersRengiAl,
  asama,
  ayarlar,
  toplamSn,
  calisiyor,
  odakSayaci,
  toplamOdakDk,
  pomoSayilari,
  onAsamaSec,
  onBaslatDuraklat,
  onSifirla,
  onAsamaAtla,
  onGorevSec,
  onGorevTamamla,
  onAyarlaraGit,
  onYeniPlanAc,
}) {
  const kalanSn = usePomoKalanSn(toplamSn)
  const boyut = 246
  const cizgiKalinligi = 7
  const yaricap = (boyut - cizgiKalinligi) / 2 - 2
  const cevre = 2 * Math.PI * yaricap
  const oran = toplamSn > 0 ? Math.max(0, Math.min(1, kalanSn / toplamSn)) : 1
  const strokeDashoffset = cevre * oran

  const dersRengi = aktifGorev ? dersRengiAl(aktifGorev.ders) : 'var(--c1)'
  const halkaRengi =
    asama === 'odak' && aktifGorev
      ? dersRengi
      : 'color-mix(in srgb, var(--text) 45%, transparent)'

  const toplamPomo = aktifGorev
    ? pomodoroToplamHesapla(aktifGorev.sure_dk, ayarlar.odakDk)
    : 1
  const tamamlananPomo = aktifGorev ? pomoSayilari[aktifGorev.id] || 0 : 0
  const uzunMolayaKalan =
    ayarlar.uzunMolaAraligi - (odakSayaci % ayarlar.uzunMolaAraligi)

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* SOL SÜTUN: GENİŞ ODAK SAYACI */}
      <section
        className="au-card au-shine flex flex-col items-center justify-between p-5 text-center sm:p-8 lg:col-span-7"
        style={{ '--pc': halkaRengi }}
      >
        {/* Üst Satır: Aşama Hapları + Ayarlar Kısayolu */}
        <div className="mb-4 flex w-full flex-col items-stretch gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div
            className="grid w-full grid-cols-3 rounded-xl p-1 sm:inline-flex sm:w-auto"
            style={{ backgroundColor: 'var(--surface-subtle)' }}
          >
            {Object.entries(POMODORO_ASAMA_ETIKETLERI).map(([id, etiket]) => {
              const secili = asama === id
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onAsamaSec(id)}
                  className="cursor-pointer rounded-lg px-2.5 py-2 text-xs font-semibold transition sm:px-3 sm:py-1.5"
                  style={
                    secili
                      ? {
                          backgroundColor:
                            'color-mix(in srgb, var(--c1) 16%, var(--surface))',
                          border: '1px solid color-mix(in srgb, var(--c1) 34%, transparent)',
                          color: 'var(--text)',
                        }
                      : { border: '1px solid transparent', color: 'var(--muted)' }
                  }
                >
                  {etiket}
                </button>
              )
            })}
          </div>

          <button
            type="button"
            onClick={onAyarlaraGit}
            className="inline-flex cursor-pointer items-center justify-center gap-1.5 self-end rounded-xl border px-3 py-1.5 text-xs font-semibold transition hover:opacity-90 sm:self-auto"
            style={{
              borderColor: 'var(--line)',
              backgroundColor: 'var(--surface-subtle)',
              color: 'var(--muted)',
            }}
          >
            <Settings2 className="h-3.5 w-3.5" style={{ color: 'var(--c1)' }} />
            Süre Ayarları
          </button>
        </div>

        {/* Büyük Dairesel Sayaç */}
        <div
          className="relative my-1 rounded-full p-2.5 sm:my-2 sm:p-3"
          style={{
            background:
              'radial-gradient(circle, color-mix(in srgb, var(--pc) 18%, transparent), transparent 68%)',
          }}
        >
          <svg
            viewBox={`0 0 ${boyut} ${boyut}`}
            className="h-[214px] w-[214px] -rotate-90 block sm:h-[246px] sm:w-[246px]"
          >
            <circle
              cx={boyut / 2}
              cy={boyut / 2}
              r={yaricap}
              fill="none"
              stroke="var(--line)"
              strokeWidth={cizgiKalinligi}
            />
            <circle
              cx={boyut / 2}
              cy={boyut / 2}
              r={yaricap}
              fill="none"
              stroke={halkaRengi}
              strokeWidth={cizgiKalinligi}
              strokeLinecap="round"
              strokeDasharray={cevre}
              strokeDashoffset={strokeDashoffset}
              style={{
                transition: 'stroke-dashoffset 0.8s linear',
                filter: 'drop-shadow(0 0 8px color-mix(in srgb, var(--pc) 40%, transparent))',
              }}
            />
          </svg>

          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5">
            <strong
              className="font-mono-num text-4xl font-medium tracking-tight sm:text-5xl"
              style={{ color: 'var(--text)' }}
            >
              {sureFormatla(kalanSn)}
            </strong>
            <span
              className="max-w-[165px] truncate rounded-full px-3 py-0.5 text-xs font-semibold"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--pc) 15%, transparent)',
                color: okunakliDersMetinRengi('var(--pc)'),
              }}
            >
              {aktifGorev ? aktifGorev.ders : 'Serbest Odak'}
            </span>
          </div>
        </div>

        {/* Aktif Görev Bilgisi */}
        {aktifGorev ? (
          <div className="mt-3 space-y-2">
            <h2 className="max-w-md text-lg font-bold" style={{ color: 'var(--text)' }}>
              {aktifGorev.konu}
            </h2>
            <div className="flex items-center justify-center gap-2.5 text-xs">
              <PomodoroNoktalari
                toplam={toplamPomo}
                tamamlanan={tamamlananPomo}
                bitti={Boolean(aktifGorev.tamamlandi)}
                aktifCalisiyor={calisiyor && asama === 'odak'}
                renk={dersRengi}
              />
              <span style={{ color: 'var(--muted)' }}>
                {tamamlananPomo}/{toplamPomo} seans · {aktifGorev.sure_dk} dk
              </span>
            </div>
          </div>
        ) : (
          <div className="mt-3 space-y-1.5">
            <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
              Serbest Odak Modu
            </p>
            <p className="text-xs" style={{ color: 'var(--muted)' }}>
              Aktif görev olmadan da sayacı doğrudan kullanabilirsin.
            </p>
          </div>
        )}

        {/* Ana Kontroller */}
        <div className="mt-6 flex flex-col items-center gap-3">
          <div className="flex items-center justify-center gap-3.5">
            <button
              type="button"
              onClick={onSifirla}
              aria-label="Sayacı sıfırla"
              title="Sayacı sıfırla"
              className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border transition hover:scale-105"
              style={{
                borderColor: 'var(--line)',
                backgroundColor: 'var(--surface-subtle)',
                color: 'var(--text)',
              }}
            >
              <RotateCcw className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onBaslatDuraklat}
              className="au-btn-primary inline-flex h-13 cursor-pointer items-center justify-center gap-2 rounded-full px-7 text-sm font-bold"
            >
              {calisiyor ? (
                <>
                  <Pause className="h-4 w-4" />
                  Duraklat
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 fill-current" />
                  Başlat
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onAsamaAtla}
              aria-label="Sonraki aşamaya geç"
              title="Sonraki aşamaya geç"
              className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border transition hover:scale-105"
              style={{
                borderColor: 'var(--line)',
                backgroundColor: 'var(--surface-subtle)',
                color: 'var(--text)',
              }}
            >
              <SkipForward className="h-4 w-4" />
            </button>
          </div>

          {aktifGorev && !aktifGorev.tamamlandi && (
            <button
              type="button"
              onClick={() => onGorevTamamla(aktifGorev.id, false)}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full border px-4 text-xs font-semibold transition hover:opacity-90"
              style={{
                borderColor: 'var(--line)',
                backgroundColor: 'var(--surface-subtle)',
                color: 'var(--text)',
              }}
            >
              <Check className="h-3.5 w-3.5" style={{ color: dersRengi }} />
              Tamamlandı İşaretle
            </button>
          )}
        </div>
      </section>

      {/* SAĞ SÜTUN: OTURUM ÖZETİ + SIRADAKİ BLOKLAR */}
      <div className="space-y-4 lg:col-span-5">
        <section className="au-card grid grid-cols-3 gap-2 p-4 text-center">
          <div
            className="rounded-xl p-3"
            style={{ backgroundColor: 'var(--surface-subtle)' }}
          >
            <p
              className="font-mono-num text-xl font-bold"
              style={{ color: okunakliDersMetinRengi('var(--c1)') }}
            >
              {odakSayaci}
            </p>
            <p className="mt-0.5 text-[11px]" style={{ color: 'var(--muted)' }}>
              Tamamlanan
            </p>
          </div>
          <div
            className="rounded-xl p-3"
            style={{ backgroundColor: 'var(--surface-subtle)' }}
          >
            <p
              className="font-mono-num text-xl font-bold"
              style={{ color: okunakliDersMetinRengi('var(--c2)') }}
            >
              {toplamOdakDk} dk
            </p>
            <p className="mt-0.5 text-[11px]" style={{ color: 'var(--muted)' }}>
              Toplam Odak
            </p>
          </div>
          <div
            className="rounded-xl p-3"
            style={{ backgroundColor: 'var(--surface-subtle)' }}
          >
            <p className="font-mono-num text-xl font-bold" style={{ color: 'var(--text)' }}>
              {uzunMolayaKalan}
            </p>
            <p className="mt-0.5 text-[11px]" style={{ color: 'var(--muted)' }}>
              Uzun Molaya
            </p>
          </div>
        </section>

        <section className="au-card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-bold" style={{ color: 'var(--text)' }}>
              Odaklanılacak Bloklar
            </h3>
            <span className="text-xs" style={{ color: 'var(--muted)' }}>
              {siradakiGorevler.length} bekleyen
            </span>
          </div>

          {siradakiGorevler.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-8 text-center">
              <CheckCircle2 className="h-6 w-6" style={{ color: 'var(--c1)' }} />
              <p className="text-xs" style={{ color: 'var(--muted)' }}>
                Bekleyen çalışma bloğun kalmadı.
              </p>
              <button
                type="button"
                onClick={onYeniPlanAc}
                className="mt-1 cursor-pointer rounded-xl border px-3 py-1.5 text-xs font-semibold"
                style={{ borderColor: 'var(--line)', color: 'var(--text)' }}
              >
                Yeni Plan Oluştur
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {siradakiGorevler.slice(0, 7).map((g) => {
                const secili = aktifGorev?.id === g.id
                const renk = dersRengiAl(g.ders)
                const tPomo = pomodoroToplamHesapla(g.sure_dk, ayarlar.odakDk)
                const dPomo = pomoSayilari[g.id] || 0

                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => onGorevSec(g)}
                    className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition"
                    style={{
                      borderLeft: `3px solid ${renk}`,
                      borderColor: secili
                        ? `color-mix(in srgb, ${renk} 48%, var(--line))`
                        : 'var(--line)',
                      backgroundColor: secili
                        ? `color-mix(in srgb, ${renk} 9%, var(--surface))`
                        : 'var(--surface-subtle)',
                    }}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold" style={{ color: 'var(--text)' }}>
                        {g.konu}
                      </p>
                      <p className="text-xs" style={{ color: 'var(--muted)' }}>
                        <span
                          className="font-medium"
                          style={{ color: okunakliDersMetinRengi(renk) }}
                        >
                          {g.ders}
                        </span>{' '}
                        · {g.sure_dk} dk
                      </p>
                    </div>

                    <PomodoroNoktalari
                      toplam={tPomo}
                      tamamlanan={dPomo}
                      bitti={false}
                      aktifCalisiyor={secili && calisiyor && asama === 'odak'}
                      renk={renk}
                    />
                  </button>
                )
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
