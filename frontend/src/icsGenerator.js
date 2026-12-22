/**
 * Sınav Takvimi Planlayıcı — Pomodoro Uyumlu RFC 5545 (.ics) Takvim Üreticisi
 * Google Calendar, Apple Calendar ve Outlook ile tam uyumludur.
 */

function icsMetinKacis(metin = '') {
  return String(metin)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n')
}

/**
 * RFC 5545 §3.1 satır katlama (content line folding):
 * Çok baytlı Türkçe UTF-8 karakterleri hiç bölmeden her satırı en fazla 75 UTF-8 baytta
 * CRLF + tek boşluk ("\r\n ") ile katlar.
 */
function icsSatirKatla(satir) {
  const encoder = new TextEncoder()
  if (encoder.encode(satir).length <= 75) return satir

  const birimler =
    typeof Intl !== 'undefined' && Intl.Segmenter
      ? Array.from(new Intl.Segmenter('tr', { granularity: 'grapheme' }).segment(satir), (s) => s.segment)
      : Array.from(satir)

  const parcalar = []
  let mevcut = ''
  let mevcutBayt = 0
  // İlk satır en fazla 75 bayt; devam satırlarında baştaki boşluk 1 bayt yer kapladığı için 74 bayt
  let limit = 75

  for (const ch of birimler) {
    const chBayt = encoder.encode(ch).length
    if (mevcutBayt + chBayt > limit) {
      parcalar.push(mevcut)
      mevcut = ch
      mevcutBayt = chBayt
      limit = 74
    } else {
      mevcut += ch
      mevcutBayt += chBayt
    }
  }
  if (mevcut) parcalar.push(mevcut)
  return parcalar.join('\r\n ')
}

function yerelTarihSaatFormatla(dateObj) {
  const y = dateObj.getFullYear()
  const m = String(dateObj.getMonth() + 1).padStart(2, '0')
  const d = String(dateObj.getDate()).padStart(2, '0')
  const hh = String(dateObj.getHours()).padStart(2, '0')
  const mm = String(dateObj.getMinutes()).padStart(2, '0')
  const ss = String(dateObj.getSeconds()).padStart(2, '0')
  return `${y}${m}${d}T${hh}${mm}${ss}`
}

function utcDamgasiFormatla(dateObj) {
  return dateObj.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
}

function dosyaAdiTemizle(baslik = 'sinav-takvimi') {
  const harita = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' }
  const kucuk = baslik
    .replaceAll('İ', 'i')
    .replaceAll('I', 'i')
    .toLowerCase()
    .replace(/[çğıöşü]/g, (h) => harita[h] || h)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return `${kucuk || 'sinav-takvimi'}.ics`
}

/**
 * Uzun tekil blokları (örn. 75 veya 90 dk) isteğe bağlı olarak 2 dengeli Pomodoro seansına böler.
 */
function bloklariSeanslaraAyir(bloklar, uzunBloklariBol) {
  const seanslar = []
  for (const blok of bloklar) {
    if (uzunBloklariBol && blok.sure_dk >= 70) {
      const ilkYari = Math.round(blok.sure_dk / 2 / 5) * 5
      const ikinciYari = blok.sure_dk - ilkYari
      seanslar.push(
        { ...blok, sure_dk: ilkYari, seansEtiketi: '1/2' },
        { ...blok, sure_dk: ikinciYari, seansEtiketi: '2/2' }
      )
    } else {
      seanslar.push({ ...blok, seansEtiketi: null })
    }
  }
  return seanslar
}

/**
 * Plan verisinden Pomodoro kısa/uzun mola ritmine sahip .ics metni ve etkinlik sayısı üretir.
 */
export function icsIcerigiOlustur(plan, secenekler = {}) {
  const {
    baslangicSaati = '19:00',
    kisaMolaDk = 10,
    uzunMolaDk = 30,
    uzunMolaEsigiDk = 90,
    uzunBloklariBol = true,
    tamamlananlariAtla = true,
    bildirimDk = 15,
  } = secenekler

  const [saatStr = '19', dakikaStr = '00'] = String(baslangicSaati || '19:00').split(':')
  const hamSaat = Number(saatStr)
  const hamDakika = Number(dakikaStr)
  const basSaat = Number.isInteger(hamSaat) && hamSaat >= 0 && hamSaat <= 23 ? hamSaat : 19
  const basDakika =
    Number.isInteger(hamDakika) && hamDakika >= 0 && hamDakika <= 59 ? hamDakika : 0
  const damga = utcDamgasiFormatla(new Date())
  const takvimBasligi = plan?.baslik || 'Sınav Çalışma Planı'

  const satirlar = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Sinav Takvimi Planlayici//Pomodoro AI//TR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsMetinKacis(takvimBasligi)}`,
  ]

  let etkinlikSayisi = 0

  for (const gun of plan?.gunluk_plan || []) {
    const [yil, ay, gunNo] = (gun.tarih || '').split('-').map(Number)
    if (!yil || !ay || !gunNo) continue

    const kaynakBloklar = (gun.calisma_bloklari || []).filter((b) =>
      tamamlananlariAtla ? !b.tamamlandi : true
    )
    if (kaynakBloklar.length === 0) continue

    const seanslar = bloklariSeanslaraAyir(kaynakBloklar, uzunBloklariBol)
    const imlec = new Date(yil, ay - 1, gunNo, basSaat, basDakika, 0)
    let sonUzunMoladanBeriCalismaDk = 0

    seanslar.forEach((seans, index) => {
      const baslangic = new Date(imlec.getTime())
      const bitis = new Date(imlec.getTime() + seans.sure_dk * 60_000)

      const seansEki = seans.seansEtiketi ? ` (${seans.seansEtiketi})` : ''
      const baslik = `${seans.ders} — ${seans.odak}${seansEki}`

      const aciklamaParcalari = [
        `Konu: ${seans.konu}`,
        `Odak: ${seans.odak}`,
        `Süre: ${seans.sure_dk} dakika`,
      ]
      if (gun.gunun_ipucu) {
        aciklamaParcalari.push(`Günün İpucu: ${gun.gunun_ipucu}`)
      }

      const seansAnahtari = seans.id || `${gun.tarih}-${index}`
      const parcaEki = seans.seansEtiketi
        ? `-s${seans.seansEtiketi.replace('/', '-')}`
        : ''
      const uid = `${seansAnahtari}${parcaEki}-${plan?.id || 'local'}@sinavplanlayici.app`

      satirlar.push(
        'BEGIN:VEVENT',
        `UID:${uid}`,
        `DTSTAMP:${damga}`,
        `DTSTART:${yerelTarihSaatFormatla(baslangic)}`,
        `DTEND:${yerelTarihSaatFormatla(bitis)}`,
        `SUMMARY:${icsMetinKacis(baslik)}`,
        `DESCRIPTION:${icsMetinKacis(aciklamaParcalari.join('\n'))}`,
        'STATUS:CONFIRMED'
      )

      if (bildirimDk > 0) {
        satirlar.push(
          'BEGIN:VALARM',
          `TRIGGER:-PT${Number(bildirimDk)}M`,
          'ACTION:DISPLAY',
          `DESCRIPTION:${icsMetinKacis(`${seans.ders} çalışma bloğu ${bildirimDk} dk sonra başlıyor.`)}`,
          'END:VALARM'
        )
      }

      satirlar.push('END:VEVENT')
      etkinlikSayisi += 1

      // Sonraki seans için zaman imlecini ilerlet ve uygun molayı ekle
      imlec.setTime(bitis.getTime())
      sonUzunMoladanBeriCalismaDk += seans.sure_dk

      const sonSeansMi = index === seanslar.length - 1
      if (!sonSeansMi) {
        if (sonUzunMoladanBeriCalismaDk >= uzunMolaEsigiDk) {
          imlec.setMinutes(imlec.getMinutes() + Number(uzunMolaDk))
          sonUzunMoladanBeriCalismaDk = 0
        } else {
          imlec.setMinutes(imlec.getMinutes() + Number(kisaMolaDk))
        }
      }
    })
  }

  satirlar.push('END:VCALENDAR')

  return {
    icerik: satirlar.map(icsSatirKatla).join('\r\n') + '\r\n',
    etkinlikSayisi,
    dosyaAdi: dosyaAdiTemizle(takvimBasligi),
  }
}

/**
 * Üretilen .ics içeriğini tarayıcıda dosya olarak indirir.
 */
export function icsDosyasiIndir(plan, secenekler = {}) {
  const sonuc = icsIcerigiOlustur(plan, secenekler)
  if (sonuc.etkinlikSayisi === 0) {
    throw new Error('Aktarılacak çalışma bloğu bulunamadı (tüm görevler tamamlanmış olabilir).')
  }

  const blob = new Blob([sonuc.icerik], { type: 'text/calendar;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = sonuc.dosyaAdi
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)

  return sonuc
}
