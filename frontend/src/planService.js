import { supabase } from './supabaseClient'

/**
 * Veritabanından gelen calisma_planlari satırı + gunluk_gorevler listesini
 * arayüzün kullandığı gün gün takvim formatına çevirir.
 */
function planiArayuzFormatinaCevir(planRow, gorevler) {
  const ipuclari = planRow.gunun_ipuclari || {}
  const gunMap = new Map()

  for (const g of gorevler) {
    if (!gunMap.has(g.tarih)) {
      gunMap.set(g.tarih, {
        tarih: g.tarih,
        gunun_ipucu: ipuclari[g.tarih] || '',
        calisma_bloklari: [],
      })
    }
    gunMap.get(g.tarih).calisma_bloklari.push({
      id: g.id,
      ders: g.ders,
      konu: g.konu,
      sure_dk: g.sure_dk,
      odak: g.odak,
      tamamlandi: Boolean(g.tamamlandi),
    })
  }

  return {
    id: planRow.id,
    baslik: planRow.baslik,
    dersler: planRow.dersler || [],
    gunluk_saat: Number(planRow.gunluk_saat),
    toplam_kalan_gun: planRow.toplam_kalan_gun,
    genel_strateji: planRow.genel_strateji,
    created_at: planRow.created_at,
    gunluk_plan: Array.from(gunMap.values()),
  }
}

/**
 * Gemini'den gelen yeni takvimi calisma_planlari ve gunluk_gorevler tablolarına kaydeder.
 */
export async function planiKaydet({ userId, baslik, dersler, gunlukSaat, planData }) {
  const gununIpuclari = {}
  for (const gun of planData.gunluk_plan) {
    if (gun.gunun_ipucu) {
      gununIpuclari[gun.tarih] = gun.gunun_ipucu
    }
  }

  const otomatikBaslik =
    dersler
      .map((d) => d.ad)
      .slice(0, 2)
      .join(' & ') + (dersler.length > 2 ? ` (+${dersler.length - 2})` : '')

  const { data: kaydedilenPlan, error: planHata } = await supabase
    .from('calisma_planlari')
    .insert({
      user_id: userId,
      baslik: baslik?.trim() || otomatikBaslik || 'Sınav Çalışma Planı',
      dersler,
      gunluk_saat: Number(gunlukSaat),
      toplam_kalan_gun: planData.toplam_kalan_gun,
      genel_strateji: planData.genel_strateji,
      gunun_ipuclari: gununIpuclari,
    })
    .select()
    .single()

  if (planHata) throw planHata

  // Tüm çalışma bloklarını tek toplu sorguda (batch insert) gunluk_gorevler'e yaz
  const gorevSatirlari = []
  planData.gunluk_plan.forEach((gun) => {
    gun.calisma_bloklari.forEach((blok, index) => {
      gorevSatirlari.push({
        plan_id: kaydedilenPlan.id,
        user_id: userId,
        tarih: gun.tarih,
        ders: blok.ders,
        konu: blok.konu,
        sure_dk: blok.sure_dk,
        odak: blok.odak,
        tamamlandi: false,
        sira: index,
      })
    })
  })

  let kaydedilenGorevler = []
  if (gorevSatirlari.length > 0) {
    const { data, error: gorevHata } = await supabase
      .from('gunluk_gorevler')
      .insert(gorevSatirlari)
      .select()
      .order('tarih', { ascending: true })
      .order('sira', { ascending: true })

    if (gorevHata) throw gorevHata
    kaydedilenGorevler = data || []
  }

  return planiArayuzFormatinaCevir(kaydedilenPlan, kaydedilenGorevler)
}

/**
 * Giriş yapan öğrencinin geçmiş planlarını (en yeniden eskiye) listeler.
 */
export async function planlariListele(userId) {
  const { data, error } = await supabase
    .from('calisma_planlari')
    .select('id, baslik, toplam_kalan_gun, gunluk_saat, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })

  if (error) throw error
  return data || []
}

/**
 * Seçilen bir planın tüm detaylarını ve günlük görevlerini getirir.
 */
export async function planDetayGetir(planId) {
  const { data: planRow, error: planHata } = await supabase
    .from('calisma_planlari')
    .select('*')
    .eq('id', planId)
    .single()

  if (planHata) throw planHata

  const { data: gorevler, error: gorevHata } = await supabase
    .from('gunluk_gorevler')
    .select('*')
    .eq('plan_id', planId)
    .order('tarih', { ascending: true })
    .order('sira', { ascending: true })

  if (gorevHata) throw gorevHata

  return planiArayuzFormatinaCevir(planRow, gorevler || [])
}

/**
 * Tek bir Pomodoro bloğunun tamamlandı (tik) durumunu veritabanında günceller.
 */
export async function gorevDurumGuncelle(gorevId, tamamlandi) {
  const { error } = await supabase
    .from('gunluk_gorevler')
    .update({ tamamlandi })
    .eq('id', gorevId)

  if (error) throw error
}

/**
 * Bir planı ve ona bağlı tüm günlük görevleri (ON DELETE CASCADE) siler.
 */
export async function planiSil(planId) {
  const { error } = await supabase
    .from('calisma_planlari')
    .delete()
    .eq('id', planId)

  if (error) throw error
}
