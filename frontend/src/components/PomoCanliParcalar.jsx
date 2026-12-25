import { useEffect } from 'react'
import { sureFormatla } from '../pomodoroUtils'
import { usePomoKalanSn } from '../pomoSayacMotoru'

const VARSAYILAN_BASLIK = 'Sınav Takvimi Planlayıcı — AI Çalışma Asistanı'

/**
 * Sekme başlığını (document.title) ana uygulamayı yeniden çizmeden günceller (Q12).
 */
export function PomoSekmeBasligi({ calisiyor, toplamSn, dersAdi }) {
  const kalanSn = usePomoKalanSn(toplamSn)

  useEffect(() => {
    if (calisiyor) {
      const etiket = dersAdi || 'Odak'
      document.title = `${sureFormatla(kalanSn)} · ${etiket} — Sınav Takvimi`
    } else {
      document.title = VARSAYILAN_BASLIK
    }
  }, [calisiyor, kalanSn, dersAdi])

  useEffect(() => {
    return () => {
      document.title = VARSAYILAN_BASLIK
    }
  }, [])

  return null
}

/**
 * Üst çubukta başka sekmedeyken görünen canlı MM:SS rozeti (yalnızca kendisi güncellenir).
 */
export function UstCubukPomoRozeti({ toplamSn, onTikla }) {
  const kalanSn = usePomoKalanSn(toplamSn)

  return (
    <button
      type="button"
      onClick={onTikla}
      className="font-mono-num ml-0.5 inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold sm:ml-1 sm:px-2.5 sm:py-1 sm:text-xs"
      style={{
        backgroundColor: 'color-mix(in srgb, var(--c1) 14%, transparent)',
        borderColor: 'color-mix(in srgb, var(--c1) 35%, transparent)',
        color: 'var(--text)',
      }}
    >
      <i
        className="au-blink inline-block h-1.5 w-1.5 rounded-full"
        style={{ backgroundColor: 'var(--c1)' }}
      />
      {sureFormatla(kalanSn)}
    </button>
  )
}

/**
 * Haftalık takvim sütunundaki aktif görev kartının altındaki ince canlı ilerleme çubuğu.
 */
export function CanliPomoIlerlemeCubugu({ toplamSn, renk }) {
  const kalanSn = usePomoKalanSn(toplamSn)
  const yuzde =
    toplamSn > 0
      ? Math.max(0, Math.min(100, Math.round((1 - kalanSn / toplamSn) * 100)))
      : 0

  return (
    <span
      className="absolute bottom-0 left-0 h-[3px] transition-all duration-1000"
      style={{
        width: `${yuzde}%`,
        backgroundColor: renk,
      }}
    />
  )
}
