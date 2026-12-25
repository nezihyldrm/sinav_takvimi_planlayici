import { CheckCircle2, Pause, Play, RotateCcw, Settings2, SkipForward } from 'lucide-react'
import {
  POMODORO_ASAMA_ETIKETLERI,
  pomodoroToplamHesapla,
  sureFormatla,
} from '../pomodoroUtils'
import { usePomoKalanSn } from '../pomoSayacMotoru'
import { okunakliDersMetinRengi } from '../theme'

export function PomodoroNoktalari({ toplam, tamamlanan, bitti, aktifCalisiyor, renk }) {
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1"
      style={{ '--cd': renk }}
      title={`${bitti ? toplam : Math.min(tamamlanan, toplam)}/${toplam} seans`}
    >
      {Array.from({ length: toplam }, (_, idx) => {
        const dolu = bitti || idx < tamamlanan
        const canli = !dolu && aktifCalisiyor && idx === tamamlanan
        return (
          <i
            key={idx}
            className={`inline-block h-2 w-2 rounded-full transition ${
              canli ? 'au-dot-live' : ''
            }`}
            style={{
              border: `1.5px solid ${renk}`,
              backgroundColor: dolu ? renk : 'transparent',
              opacity: 0.9,
            }}
          />
        )
      })}
    </span>
  )
}

export default function PomodoroKart({
  aktifGorev,
  dersRengi,
  asama,
  ayarlar,
  toplamSn,
  calisiyor,
  duraklatildi = false,
  tamamlananPomo,
  onBaslatDuraklat,
  onSifirla,
  onAsamaAtla,
  onAyarlaraGit,
  onYeniPlanAc,
  tumBloklarBitti,
}) {
  const kalanSn = usePomoKalanSn(toplamSn)
  const boyut = 186
  const cizgiKalinligi = 6
  const yaricap = (boyut - cizgiKalinligi) / 2 - 2
  const cevre = 2 * Math.PI * yaricap
  const oran = toplamSn > 0 ? Math.max(0, Math.min(1, kalanSn / toplamSn)) : 1
  const strokeDashoffset = cevre * oran

  const toplamPomo = aktifGorev
    ? pomodoroToplamHesapla(aktifGorev.sure_dk, ayarlar.odakDk)
    : 1
  const halkaRengi =
    asama === 'odak'
      ? aktifGorev
        ? dersRengi
        : 'var(--c1)'
      : 'color-mix(in srgb, var(--text) 45%, transparent)'

  const asamaBilgisi =
    asama === 'odak'
      ? aktifGorev
        ? `Seans ${Math.min(tamamlananPomo + 1, toplamPomo)}/${toplamPomo}`
        : `${ayarlar.odakDk} dk`
      : asama === 'uzun'
        ? `Uzun mola · ${ayarlar.uzunMolaDk} dk`
        : `Kısa mola · ${ayarlar.kisaMolaDk} dk`

  const bosGorunum = !aktifGorev && !calisiyor && !duraklatildi && asama === 'odak'

  return (
    <section
      className="au-card au-shine flex flex-col items-center justify-between p-5 text-center sm:p-6"
      style={{ '--pc': halkaRengi }}
    >
      {bosGorunum ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2.5 py-6">
          <div
            className="flex h-14 w-14 items-center justify-center rounded-full"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--c1) 15%, transparent)',
              color: 'var(--c1)',
            }}
          >
            <CheckCircle2 className="h-7 w-7" />
          </div>
          <p className="text-base font-bold" style={{ color: 'var(--text)' }}>
            {tumBloklarBitti ? 'Plandaki tüm blokları tamamladın!' : 'Odaklanacak aktif blok yok'}
          </p>
          <p className="max-w-xs text-xs leading-relaxed" style={{ color: 'var(--muted)' }}>
            {tumBloklarBitti
              ? 'Harika bir tempo yakaladın. İstersen yeni bir sınav planı oluşturabilirsin.'
              : 'Sınavlarını ekleyip plan oluşturduğunda takvimle bağlantılı Pomodoro sayacı burada hazır olacak.'}
          </p>
          {onYeniPlanAc && (
            <button
              type="button"
              onClick={onYeniPlanAc}
              className="mt-2 cursor-pointer rounded-xl border px-3.5 py-2 text-xs font-semibold transition hover:opacity-90"
              style={{
                borderColor: 'var(--line)',
                backgroundColor: 'var(--surface-subtle)',
                color: 'var(--text)',
              }}
            >
              Yeni Plan Oluştur
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Üst Aşama Başlığı + Ayarlara Hızlı Geçiş */}
          <div className="flex w-full items-center justify-between gap-2">
            <span
              className="text-[11px] font-bold tracking-widest uppercase"
              style={{ color: 'var(--muted)' }}
            >
              {POMODORO_ASAMA_ETIKETLERI[asama]} · {asamaBilgisi}
            </span>

            {onAyarlaraGit && (
              <button
                type="button"
                onClick={onAyarlaraGit}
                title="Pomodoro sekmesini ve ayarları aç"
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition hover:opacity-90"
                style={{
                  borderColor: 'var(--line)',
                  color: 'var(--muted)',
                }}
              >
                <Settings2 className="h-3 w-3" style={{ color: 'var(--c1)' }} />
                Ayarlar
              </button>
            )}
          </div>

          {/* Aurora v2 Halesi ve Dairesel Sayaç */}
          <div
            className="relative my-3 rounded-full p-2"
            style={{
              background:
                'radial-gradient(circle, color-mix(in srgb, var(--pc) 18%, transparent), transparent 68%)',
            }}
          >
            <svg
              viewBox={`0 0 ${boyut} ${boyut}`}
              width={boyut}
              height={boyut}
              className="-rotate-90 block"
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
                  filter: 'drop-shadow(0 0 7px color-mix(in srgb, var(--pc) 38%, transparent))',
                }}
              />
            </svg>

            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
              <strong
                className="font-mono-num text-4xl font-medium tracking-tight"
                style={{ color: 'var(--text)' }}
              >
                {sureFormatla(kalanSn)}
              </strong>
              <span
                className="max-w-[130px] truncate rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--pc) 15%, transparent)',
                  color: okunakliDersMetinRengi('var(--pc)'),
                }}
              >
                {aktifGorev ? aktifGorev.ders : 'Serbest Odak'}
              </span>
            </div>
          </div>

          {/* Aktif Görev Konusu ve Noktalar */}
          {aktifGorev ? (
            <div className="space-y-2">
              <p
                className="line-clamp-2 max-w-[290px] text-sm font-semibold leading-snug"
                style={{ color: 'var(--text)' }}
              >
                {aktifGorev.konu}
              </p>

              <div className="flex items-center justify-center gap-2">
                <PomodoroNoktalari
                  toplam={toplamPomo}
                  tamamlanan={tamamlananPomo}
                  bitti={Boolean(aktifGorev.tamamlandi)}
                  aktifCalisiyor={calisiyor && asama === 'odak'}
                  renk={dersRengi}
                />
                <span className="text-[11px]" style={{ color: 'var(--muted)' }}>
                  · {aktifGorev.sure_dk} dk
                </span>
              </div>
            </div>
          ) : (
            <p className="text-xs font-medium" style={{ color: 'var(--muted)' }}>
              Devam eden odak oturumu
            </p>
          )}

          {/* Kontrol Düğmeleri */}
          <div className="mt-4 flex items-center justify-center gap-3.5">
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
              aria-label={calisiyor ? 'Duraklat' : 'Başlat'}
              title={calisiyor ? 'Duraklat' : 'Başlat'}
              className="au-btn-primary flex h-14 w-14 cursor-pointer items-center justify-center rounded-full transition hover:scale-105"
            >
              {calisiyor ? (
                <Pause className="h-5 w-5" />
              ) : (
                <Play className="ml-0.5 h-5 w-5 fill-current" />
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
        </>
      )}
    </section>
  )
}
