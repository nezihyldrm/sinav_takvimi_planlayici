import { useState } from 'react'
import {
  Bell,
  BellOff,
  LogOut,
  Mail,
  Moon,
  Palette,
  RotateCcw,
  Settings2,
  Sun,
  Trash2,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react'
import { AURORA_PALETLERI } from '../theme'
import {
  VARSAYILAN_POMO_AYARLARI,
  bildirimIzniDurumu,
  bildirimIzniIste,
  tarayiciBildirimiGonder,
} from '../pomodoroUtils'
import SifreDegistirKarti from './SifreDegistirKarti'

const ODAK_SECENEKLERI = [15, 25, 40, 50]
const KISA_MOLA_SECENEKLERI = [5, 10, 15]
const UZUN_MOLA_SECENEKLERI = [15, 20, 30]
const ARALIK_SECENEKLERI = [2, 3, 4, 5]

function AyarAnahtari({ etiket, ariaEtiketi, aciklama, aktif, onDegistir }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <div className="min-w-0">
        <p className="text-xs font-semibold" style={{ color: 'var(--text)' }}>
          {etiket}
        </p>
        {aciklama && (
          <p className="mt-0.5 text-[11px] leading-snug" style={{ color: 'var(--muted)' }}>
            {aciklama}
          </p>
        )}
      </div>

      <button
        type="button"
        role="switch"
        aria-label={ariaEtiketi || (typeof etiket === 'string' ? etiket : 'Ayar anahtarı')}
        aria-checked={aktif}
        onClick={() => onDegistir(!aktif)}
        className="relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition"
        style={{
          backgroundColor: aktif ? 'var(--c1)' : 'var(--surface-subtle)',
          borderColor: aktif ? 'var(--c1)' : 'var(--line)',
        }}
      >
        <span
          className="inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform"
          style={{
            transform: aktif ? 'translateX(22px)' : 'translateX(3px)',
          }}
        />
      </button>
    </div>
  )
}

export default function AyarlarSekmesi({
  tema,
  onTemaSec,
  paletId,
  onPaletSec,
  pomoAyarlari,
  onPomoAyarGuncelle,
  onPomoAyarSifirla,
  onSesTesti,
  onSeansSayacSifirla,
  email,
  sifreliHesap = true,
  onSifreDegisti,
  kredi,
  onCikisYap,
}) {
  const [bildirimIzni, setBildirimIzni] = useState(bildirimIzniDurumu)

  const bildirimAnahtariDegistir = async (yeniDeger) => {
    if (yeniDeger) {
      const izin = await bildirimIzniIste()
      setBildirimIzni(izin)
      if (izin === 'denied') {
        onPomoAyarGuncelle('bildirimAcik', false)
        return
      }
    }
    onPomoAyarGuncelle('bildirimAcik', yeniDeger)
  }

  const hapStil = (secili) =>
    secili
      ? {
          backgroundColor: 'color-mix(in srgb, var(--c1) 18%, var(--surface))',
          borderColor: 'color-mix(in srgb, var(--c1) 48%, transparent)',
          color: 'var(--text)',
        }
      : {
          backgroundColor: 'var(--surface-subtle)',
          borderColor: 'var(--line)',
          color: 'var(--muted)',
        }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-2xl font-bold tracking-tight" style={{ color: 'var(--text)' }}>
          Ayarlar
        </h2>
        <p className="mt-0.5 text-sm" style={{ color: 'var(--muted)' }}>
          Görünüm, renk paleti, Pomodoro süreleri ve hesap tercihlerini buradan yönetebilirsin.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* SOL SÜTUN: GÖRÜNÜM + HESAP & KREDİ */}
        <div className="space-y-4 lg:col-span-6">
          {/* 1. GÖRÜNÜM & TEMA */}
          <section className="au-card au-shine space-y-5 p-4 sm:p-6">
            <h3
              className="flex items-center gap-2 text-base font-bold"
              style={{ color: 'var(--text)' }}
            >
              <Palette className="h-4 w-4" style={{ color: 'var(--c1)' }} />
              Görünüm & Renk Paleti
            </h3>

            {/* Açık / Koyu Mod */}
            <div>
              <p className="mb-2 text-xs font-semibold" style={{ color: 'var(--muted)' }}>
                Tema Modu
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => onTemaSec('dark')}
                  className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border py-3 text-xs font-semibold transition"
                  style={hapStil(tema === 'dark')}
                >
                  <Moon
                    className="h-4 w-4"
                    style={{ color: tema === 'dark' ? 'var(--c1)' : 'currentColor' }}
                  />
                  Koyu Mod
                </button>
                <button
                  type="button"
                  onClick={() => onTemaSec('light')}
                  className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border py-3 text-xs font-semibold transition"
                  style={hapStil(tema === 'light')}
                >
                  <Sun
                    className="h-4 w-4"
                    style={{ color: tema === 'light' ? 'var(--c1)' : 'currentColor' }}
                  />
                  Açık Mod
                </button>
              </div>
            </div>

            {/* 4 Aurora v2 Renk Paleti */}
            <div>
              <p className="mb-2 text-xs font-semibold" style={{ color: 'var(--muted)' }}>
                Aurora v2 Renk Paleti
              </p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {AURORA_PALETLERI.map((p) => {
                  const secili = paletId === p.id
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onPaletSec(p.id)}
                      className="flex cursor-pointer flex-col gap-2 rounded-xl border p-3 text-left transition"
                      style={hapStil(secili)}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold" style={{ color: 'var(--text)' }}>
                          {p.ad}
                        </span>
                        {secili && (
                          <span
                            className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                            style={{
                              backgroundColor:
                                'color-mix(in srgb, var(--c1) 20%, transparent)',
                              color: 'var(--text)',
                            }}
                          >
                            Aktif
                          </span>
                        )}
                      </div>
                      <div className="flex gap-1.5">
                        {p.renkler.slice(0, 4).map((hex) => (
                          <i
                            key={hex}
                            className="h-2 flex-1 rounded-full"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>
          </section>

          {/* 2. HESAP & KREDİ */}
          <section className="au-card space-y-4 p-4 sm:p-6">
            <h3 className="text-base font-bold" style={{ color: 'var(--text)' }}>
              Hesap & Haftalık Kredi
            </h3>

            <div className="space-y-2.5">
              <div
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-3 text-xs"
                style={{
                  borderColor: 'var(--line)',
                  backgroundColor: 'var(--surface-subtle)',
                }}
              >
                <span
                  className="inline-flex shrink-0 items-center gap-2"
                  style={{ color: 'var(--muted)' }}
                >
                  <Mail className="h-3.5 w-3.5" style={{ color: 'var(--c1)' }} />
                  E-posta
                </span>
                <strong className="min-w-0 truncate" style={{ color: 'var(--text)' }}>
                  {email}
                </strong>
              </div>

              <div
                className="flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-xs"
                style={{
                  borderColor: 'var(--line)',
                  backgroundColor: 'var(--surface-subtle)',
                }}
              >
                <span className="inline-flex items-center gap-2" style={{ color: 'var(--muted)' }}>
                  <Zap className="h-3.5 w-3.5" style={{ color: 'var(--c1)' }} />
                  Kalan Haftalık Kredi
                </span>
                <strong className="font-mono-num" style={{ color: 'var(--text)' }}>
                  {kredi !== null ? `${kredi} / 10` : '...'}
                </strong>
              </div>
            </div>

            <p className="text-xs leading-relaxed" style={{ color: 'var(--muted)' }}>
              Her yeni plan oluşturma ve yeniden dengeleme 1 kredi kullanır. Kredin her{' '}
              <strong style={{ color: 'var(--text)' }}>Pazartesi 00:00&apos;da</strong>{' '}
              ücretsiz olarak 10&apos;a tamamlanır.
            </p>

            <SifreDegistirKarti
              email={email}
              sifreliHesap={sifreliHesap}
              onBasarili={onSifreDegisti}
            />

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={onSeansSayacSifirla}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition hover:opacity-90"
                style={{
                  borderColor: 'var(--line)',
                  backgroundColor: 'var(--surface-subtle)',
                  color: 'var(--muted)',
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Seans Sayaçlarını Sıfırla
              </button>

              <button
                type="button"
                onClick={onCikisYap}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold transition hover:opacity-90"
                style={{ color: 'var(--alert-rose-text)' }}
              >
                <LogOut className="h-3.5 w-3.5" />
                Çıkış Yap
              </button>
            </div>
          </section>
        </div>

        {/* SAĞ SÜTUN: POMODORO AYARLARI */}
        <section className="au-card au-shine space-y-5 p-4 sm:p-6 lg:col-span-6">
          <div className="flex items-center justify-between">
            <h3
              className="flex items-center gap-2 text-base font-bold"
              style={{ color: 'var(--text)' }}
            >
              <Settings2 className="h-4 w-4" style={{ color: 'var(--c1)' }} />
              Pomodoro Ayarları
            </h3>

            <button
              type="button"
              onClick={onPomoAyarSifirla}
              className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold transition hover:underline"
              style={{ color: 'var(--muted)' }}
            >
              <RotateCcw className="h-3 w-3" />
              Varsayılana Dön
            </button>
          </div>

          {/* Odak Süresi */}
          <div>
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-semibold" style={{ color: 'var(--muted)' }}>
                Odak Süresi
              </span>
              <strong className="font-mono-num" style={{ color: 'var(--text)' }}>
                {pomoAyarlari.odakDk} dk
              </strong>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {ODAK_SECENEKLERI.map((dk) => (
                <button
                  key={dk}
                  type="button"
                  onClick={() => onPomoAyarGuncelle('odakDk', dk)}
                  className="cursor-pointer rounded-xl border py-2 text-xs font-semibold transition"
                  style={hapStil(pomoAyarlari.odakDk === dk)}
                >
                  {dk} dk
                </button>
              ))}
            </div>
            <input
              type="range"
              aria-label="Odak süresi (dakika)"
              min="10"
              max="60"
              step="5"
              value={pomoAyarlari.odakDk}
              onChange={(e) => onPomoAyarGuncelle('odakDk', Number(e.target.value))}
              className="au-range mt-2.5 w-full"
            />
          </div>

          {/* Kısa ve Uzun Mola */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="font-semibold" style={{ color: 'var(--muted)' }}>
                  Kısa Mola
                </span>
                <strong className="font-mono-num" style={{ color: 'var(--text)' }}>
                  {pomoAyarlari.kisaMolaDk} dk
                </strong>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {KISA_MOLA_SECENEKLERI.map((dk) => (
                  <button
                    key={dk}
                    type="button"
                    onClick={() => onPomoAyarGuncelle('kisaMolaDk', dk)}
                    className="cursor-pointer rounded-xl border py-2 text-xs font-semibold transition"
                    style={hapStil(pomoAyarlari.kisaMolaDk === dk)}
                  >
                    {dk} dk
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="font-semibold" style={{ color: 'var(--muted)' }}>
                  Uzun Mola
                </span>
                <strong className="font-mono-num" style={{ color: 'var(--text)' }}>
                  {pomoAyarlari.uzunMolaDk} dk
                </strong>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {UZUN_MOLA_SECENEKLERI.map((dk) => (
                  <button
                    key={dk}
                    type="button"
                    onClick={() => onPomoAyarGuncelle('uzunMolaDk', dk)}
                    className="cursor-pointer rounded-xl border py-2 text-xs font-semibold transition"
                    style={hapStil(pomoAyarlari.uzunMolaDk === dk)}
                  >
                    {dk} dk
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Uzun Mola Aralığı */}
          <div>
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-semibold" style={{ color: 'var(--muted)' }}>
                Uzun Mola Aralığı
              </span>
              <span className="text-[11px]" style={{ color: 'var(--muted)' }}>
                Her {pomoAyarlari.uzunMolaAraligi} odakta bir
              </span>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {ARALIK_SECENEKLERI.map((sayi) => (
                <button
                  key={sayi}
                  type="button"
                  onClick={() => onPomoAyarGuncelle('uzunMolaAraligi', sayi)}
                  className="cursor-pointer rounded-xl border py-2 text-xs font-semibold transition"
                  style={hapStil(pomoAyarlari.uzunMolaAraligi === sayi)}
                >
                  {sayi} seans
                </button>
              ))}
            </div>
          </div>

          {/* Davranış Anahtarları */}
          <div className="divide-y border-t pt-2" style={{ borderColor: 'var(--line)' }}>
            <div style={{ borderColor: 'var(--line)' }}>
              <AyarAnahtari
                ariaEtiketi="Süre bitiş zili"
                etiket={
                  <span className="inline-flex items-center gap-2">
                    {pomoAyarlari.sesAcik ? (
                      <Volume2 className="h-3.5 w-3.5" style={{ color: 'var(--c1)' }} />
                    ) : (
                      <VolumeX className="h-3.5 w-3.5" style={{ color: 'var(--muted)' }} />
                    )}
                    Süre Bitiş Zili
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        onSesTesti()
                      }}
                      className="cursor-pointer rounded-md border px-2 py-0.5 text-[10px] font-semibold"
                      style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}
                    >
                      Sesi Dene
                    </button>
                  </span>
                }
                aciklama="Odak veya mola bittiğinde hafif bildirim sesi çalar"
                aktif={pomoAyarlari.sesAcik}
                onDegistir={(val) => onPomoAyarGuncelle('sesAcik', val)}
              />
            </div>

            <div style={{ borderColor: 'var(--line)' }}>
              <AyarAnahtari
                ariaEtiketi="Tarayıcı bildirimi"
                etiket={
                  <span className="inline-flex flex-wrap items-center gap-2">
                    {pomoAyarlari.bildirimAcik && bildirimIzni !== 'denied' ? (
                      <Bell className="h-3.5 w-3.5" style={{ color: 'var(--c1)' }} />
                    ) : (
                      <BellOff className="h-3.5 w-3.5" style={{ color: 'var(--muted)' }} />
                    )}
                    Tarayıcı Bildirimi
                    {bildirimIzni === 'granted' && pomoAyarlari.bildirimAcik && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          tarayiciBildirimiGonder(
                            'Sınav Takvimi Planlayıcı',
                            'Bildirimler aktif! Seans veya mola bittiğinde haber vereceğiz.'
                          )
                        }}
                        className="cursor-pointer rounded-md border px-2 py-0.5 text-[10px] font-semibold"
                        style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}
                      >
                        Test Et
                      </button>
                    )}
                  </span>
                }
                aciklama={
                  bildirimIzni === 'unsupported'
                    ? 'Bu tarayıcı masaüstü bildirimlerini desteklemiyor'
                    : bildirimIzni === 'denied'
                      ? 'Tarayıcı adres çubuğundan bildirim izni engellenmiş'
                      : 'Sekme arka plandayken odak veya mola bittiğinde masaüstü/mobil bildirim gönderir'
                }
                aktif={Boolean(pomoAyarlari.bildirimAcik && bildirimIzni !== 'denied')}
                onDegistir={bildirimAnahtariDegistir}
              />
            </div>

            <div style={{ borderColor: 'var(--line)' }}>
              <AyarAnahtari
                etiket="Blok Bitince Takvimde Otomatik İşaretle"
                aciklama="Bir bloğun tüm seansları bittiğinde görev veritabanında tamamlandı sayılır"
                aktif={pomoAyarlari.otomatikTamamla}
                onDegistir={(val) => onPomoAyarGuncelle('otomatikTamamla', val)}
              />
            </div>

            <div style={{ borderColor: 'var(--line)' }}>
              <AyarAnahtari
                etiket="Molaları Otomatik Başlat"
                aciklama="Odak bittiğinde mola sayacı beklemeden kendiliğinden başlar"
                aktif={pomoAyarlari.otomatikMola}
                onDegistir={(val) => onPomoAyarGuncelle('otomatikMola', val)}
              />
            </div>
          </div>

          <p className="text-[11px]" style={{ color: 'var(--muted)' }}>
            Varsayılan: {VARSAYILAN_POMO_AYARLARI.odakDk} dk odak ·{' '}
            {VARSAYILAN_POMO_AYARLARI.kisaMolaDk} dk kısa ·{' '}
            {VARSAYILAN_POMO_AYARLARI.uzunMolaDk} dk uzun mola. Tüm tercihlerin tarayıcında
            otomatik saklanır.
          </p>
        </section>
      </div>
    </div>
  )
}
