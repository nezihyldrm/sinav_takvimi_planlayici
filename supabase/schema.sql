-- ============================================================================
-- Sınav Takvimi Planlayıcı — Supabase (PostgreSQL) Veritabanı Şeması
-- ============================================================================
-- Kullanım: Supabase Panel → SQL Editor → New query bölümüne yapıştırıp
-- "Run" butonuna basarak tüm tabloları, indeksleri, RLS güvenlik kurallarını
-- ve atomik kredi fonksiyonunu tek seferde kurabilirsiniz.
-- ============================================================================

-- 1. Güvenli dahili şema (public Data API üzerinden dışarıya kapalı)
create schema if not exists private;

-- 2. PROFİLLER TABLOSU (Her öğrencinin hesabı ve kredi cüzdanı)
create table if not exists public.profiller (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  kredi integer not null default 10 check (kredi >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. ÇALIŞMA PLANLARI TABLOSU (Oluşturulan her sınav takviminin kapak bilgisi)
create table if not exists public.calisma_planlari (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  baslik text not null default 'Sınav Çalışma Planı' check (char_length(baslik) <= 200),
  dersler jsonb not null default '[]'::jsonb,
  gunluk_saat numeric(4, 1) not null check (gunluk_saat >= 0.5 and gunluk_saat <= 12.0),
  toplam_kalan_gun integer not null check (toplam_kalan_gun >= 0),
  genel_strateji text not null check (char_length(genel_strateji) <= 4000),
  gunun_ipuclari jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- 4. GÜNLÜK GÖREVLER TABLOSU (Her plana bağlı tek tek Pomodoro çalışma blokları)
create table if not exists public.gunluk_gorevler (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.calisma_planlari(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  tarih date not null,
  ders text not null check (char_length(ders) <= 150),
  konu text not null check (char_length(konu) <= 500),
  sure_dk integer not null check (sure_dk >= 15 and sure_dk <= 90),
  odak text not null check (char_length(odak) <= 100),
  tamamlandi boolean not null default false,
  sira integer not null default 0,
  created_at timestamptz not null default now()
);

-- 5. PERFORMANS İNDEKSLERİ (Foreign Key + RLS sütunları)
create index if not exists calisma_planlari_user_created_idx
  on public.calisma_planlari (user_id, created_at desc);

create index if not exists gunluk_gorevler_plan_tarih_idx
  on public.gunluk_gorevler (plan_id, tarih, sira);

create index if not exists gunluk_gorevler_user_id_idx
  on public.gunluk_gorevler (user_id);

-- 6. SATIR BAZLI GÜVENLİK (RLS) ETKİNLEŞTİRME
alter table public.profiller enable row level security;
alter table public.calisma_planlari enable row level security;
alter table public.gunluk_gorevler enable row level security;

-- 7. DATA API ERİŞİM İZİNLERİ (anon erişimi kapalı)
revoke all on public.profiller from anon;
revoke all on public.calisma_planlari from anon;
revoke all on public.gunluk_gorevler from anon;

-- Profiller: Öğrenci sadece kendi profilini/kredisini okuyabilir (tarayıcıdan kredi değiştiremez)
grant select on public.profiller to authenticated;

-- Planlar ve Görevler: Oluşturma (INSERT) yalnızca Backend atomik fonksiyonuyla yapılır;
-- giriş yapan kullanıcı kendi satırlarını okuyabilir, silebilir ve görevlerde SADECE tamamlandi sütununu güncelleyebilir
revoke update on public.calisma_planlari from authenticated;
revoke update on public.gunluk_gorevler from authenticated;
grant select, delete on public.calisma_planlari to authenticated;
grant select, delete on public.gunluk_gorevler to authenticated;
grant update (tamamlandi) on public.gunluk_gorevler to authenticated;

-- Backend (service_role) tam erişim
grant select, insert, update, delete on public.profiller to service_role;
grant select, insert, update, delete on public.calisma_planlari to service_role;
grant select, insert, update, delete on public.gunluk_gorevler to service_role;

-- 8. RLS POLİTİKALARI (Her kullanıcı SADECE kendi user_id satırlarına erişir)
drop policy if exists "profiller_select_own" on public.profiller;
create policy "profiller_select_own"
  on public.profiller for select
  to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "calisma_planlari_select_own" on public.calisma_planlari;
create policy "calisma_planlari_select_own"
  on public.calisma_planlari for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "calisma_planlari_update_own" on public.calisma_planlari;

drop policy if exists "calisma_planlari_delete_own" on public.calisma_planlari;
create policy "calisma_planlari_delete_own"
  on public.calisma_planlari for delete
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "gunluk_gorevler_select_own" on public.gunluk_gorevler;
create policy "gunluk_gorevler_select_own"
  on public.gunluk_gorevler for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "gunluk_gorevler_update_own" on public.gunluk_gorevler;
create policy "gunluk_gorevler_update_own"
  on public.gunluk_gorevler for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "gunluk_gorevler_delete_own" on public.gunluk_gorevler;
create policy "gunluk_gorevler_delete_own"
  on public.gunluk_gorevler for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- 9. YENİ KULLANICI KAYIT OLUNCA OTOMATİK 10 KREDİLİ PROFİL OLUŞTURAN TRIGGER
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiller (id, email, kredi)
  values (new.id, coalesce(new.email, ''), 10)
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function private.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- 10. ATOMİK KREDİ DÜŞME FONKSİYONU (Sadece Backend service_role çağırabilir)
create or replace function public.kredi_dus(hedef_user_id uuid)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  kalan_kredi integer;
begin
  update public.profiller
  set kredi = kredi - 1,
      updated_at = now()
  where id = hedef_user_id
    and kredi > 0
  returning kredi into kalan_kredi;

  return kalan_kredi;
end;
$$;

revoke all on function public.kredi_dus(uuid) from public, anon, authenticated;
grant execute on function public.kredi_dus(uuid) to service_role;

-- 11. ATOMİK PLAN KAYDI + KREDİ DÜŞME FONKSİYONU (Tek ACID işleminde çalışır)
create or replace function public.plani_kaydet_ve_kredi_dus(
  hedef_user_id uuid,
  hedef_baslik text,
  hedef_dersler jsonb,
  hedef_gunluk_saat numeric,
  hedef_toplam_kalan_gun integer,
  hedef_genel_strateji text,
  hedef_gunun_ipuclari jsonb,
  hedef_gorevler jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  kalan_kredi integer;
  yeni_plan_id uuid;
  yeni_created_at timestamptz;
  kaydedilen_gorevler jsonb;
begin
  update public.profiller
  set kredi = kredi - 1,
      updated_at = now()
  where id = hedef_user_id
    and kredi > 0
  returning kredi into kalan_kredi;

  if kalan_kredi is null then
    return null;
  end if;

  insert into public.calisma_planlari (
    user_id,
    baslik,
    dersler,
    gunluk_saat,
    toplam_kalan_gun,
    genel_strateji,
    gunun_ipuclari
  )
  values (
    hedef_user_id,
    coalesce(nullif(trim(hedef_baslik), ''), 'Sınav Çalışma Planı'),
    coalesce(hedef_dersler, '[]'::jsonb),
    hedef_gunluk_saat,
    hedef_toplam_kalan_gun,
    hedef_genel_strateji,
    coalesce(hedef_gunun_ipuclari, '{}'::jsonb)
  )
  returning id, created_at into yeni_plan_id, yeni_created_at;

  with eklenenler as (
    insert into public.gunluk_gorevler (
      plan_id,
      user_id,
      tarih,
      ders,
      konu,
      sure_dk,
      odak,
      tamamlandi,
      sira
    )
    select
      yeni_plan_id,
      hedef_user_id,
      (g->>'tarih')::date,
      g->>'ders',
      g->>'konu',
      (g->>'sure_dk')::integer,
      g->>'odak',
      false,
      coalesce((g->>'sira')::integer, 0)
    from jsonb_array_elements(coalesce(hedef_gorevler, '[]'::jsonb)) as g
    returning id, tarih, ders, konu, sure_dk, odak, tamamlandi, sira
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', id,
        'tarih', tarih,
        'ders', ders,
        'konu', konu,
        'sure_dk', sure_dk,
        'odak', odak,
        'tamamlandi', tamamlandi,
        'sira', sira
      )
      order by tarih asc, sira asc
    ),
    '[]'::jsonb
  )
  into kaydedilen_gorevler
  from eklenenler;

  return jsonb_build_object(
    'plan_id', yeni_plan_id,
    'created_at', yeni_created_at,
    'kalan_kredi', kalan_kredi,
    'gorevler', kaydedilen_gorevler
  );
end;
$$;

revoke all on function public.plani_kaydet_ve_kredi_dus(
  uuid, text, jsonb, numeric, integer, text, jsonb, jsonb
) from public, anon, authenticated;

grant execute on function public.plani_kaydet_ve_kredi_dus(
  uuid, text, jsonb, numeric, integer, text, jsonb, jsonb
) to service_role;

-- 11B. GEMİNİ ÖNCESİ ATOMİK KREDİ REZERVASYONU, EŞZAMANLILIK KİLİDİ VE İADE SİSTEMİ
grant usage on schema private to service_role;

create table if not exists private.plan_uretim_istekleri (
  istek_anahtari text primary key check (char_length(istek_anahtari) between 8 and 128),
  user_id uuid not null references auth.users(id) on delete cascade,
  durum text not null check (durum in ('isleniyor', 'tamamlandi', 'iptal')),
  plan_id uuid references public.calisma_planlari(id) on delete set null,
  yanit jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists plan_uretim_istekleri_user_created_idx
  on private.plan_uretim_istekleri (user_id, created_at desc);

revoke all on private.plan_uretim_istekleri from public, anon, authenticated;
grant select, insert, update, delete on private.plan_uretim_istekleri to service_role;

create or replace function public.kredi_rezerve_et(
  hedef_user_id uuid,
  hedef_istek_anahtari text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  mevcut_kredi integer;
  kalan_kredi integer;
  bayat_sayi integer;
  son_dakika_sayisi integer;
  mevcut_istek record;
  eski_iptal_var boolean := false;
begin
  select kredi into mevcut_kredi
  from public.profiller
  where id = hedef_user_id
  for update;

  if not found then
    return jsonb_build_object('durum', 'kullanici_yok');
  end if;

  with bayatlar as (
    update private.plan_uretim_istekleri
    set durum = 'iptal',
        updated_at = now()
    where user_id = hedef_user_id
      and durum = 'isleniyor'
      and created_at < now() - interval '3 minutes'
    returning 1
  )
  select count(*) into bayat_sayi from bayatlar;

  if bayat_sayi > 0 then
    update public.profiller
    set kredi = kredi + bayat_sayi,
        updated_at = now()
    where id = hedef_user_id
    returning kredi into mevcut_kredi;
  end if;

  select user_id, durum, yanit
  into mevcut_istek
  from private.plan_uretim_istekleri
  where istek_anahtari = hedef_istek_anahtari;

  if found then
    if mevcut_istek.user_id <> hedef_user_id then
      return jsonb_build_object('durum', 'gecersiz_anahtar');
    end if;
    if mevcut_istek.durum = 'tamamlandi' and mevcut_istek.yanit is not null then
      return jsonb_build_object('durum', 'tekrar_yanit', 'yanit', mevcut_istek.yanit);
    end if;
    if mevcut_istek.durum = 'isleniyor' then
      return jsonb_build_object('durum', 'devam_ediyor');
    end if;
    eski_iptal_var := true;
  end if;

  if exists (
    select 1
    from private.plan_uretim_istekleri
    where user_id = hedef_user_id
      and durum = 'isleniyor'
  ) then
    return jsonb_build_object('durum', 'eszamanli_kilit');
  end if;

  -- K1: İptal/başarısız denemeler silinmediği için aynı anahtarla bile her deneme 5/dk sınırına sayılır
  select count(*) into son_dakika_sayisi
  from private.plan_uretim_istekleri
  where user_id = hedef_user_id
    and created_at >= now() - interval '1 minute';

  if son_dakika_sayisi >= 5 then
    return jsonb_build_object('durum', 'hiz_siniri');
  end if;

  if mevcut_kredi <= 0 then
    return jsonb_build_object('durum', 'kredi_yok');
  end if;

  if eski_iptal_var then
    update private.plan_uretim_istekleri
    set istek_anahtari = 'iptal:' || pg_catalog.gen_random_uuid()::text,
        updated_at = now()
    where istek_anahtari = hedef_istek_anahtari
      and user_id = hedef_user_id
      and durum = 'iptal';
  end if;

  update public.profiller
  set kredi = kredi - 1,
      updated_at = now()
  where id = hedef_user_id
  returning kredi into kalan_kredi;

  insert into private.plan_uretim_istekleri (istek_anahtari, user_id, durum)
  values (hedef_istek_anahtari, hedef_user_id, 'isleniyor');

  return jsonb_build_object('durum', 'rezerve_edildi', 'kalan_kredi', kalan_kredi);
end;
$$;

revoke all on function public.kredi_rezerve_et(uuid, text) from public, anon, authenticated;
grant execute on function public.kredi_rezerve_et(uuid, text) to service_role;

create or replace function public.kredi_iade_et(
  hedef_user_id uuid,
  hedef_istek_anahtari text
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  guncel_kredi integer;
begin
  update private.plan_uretim_istekleri
  set durum = 'iptal',
      updated_at = now()
  where istek_anahtari = hedef_istek_anahtari
    and user_id = hedef_user_id
    and durum = 'isleniyor';

  if not found then
    return null;
  end if;

  update public.profiller
  set kredi = kredi + 1,
      updated_at = now()
  where id = hedef_user_id
  returning kredi into guncel_kredi;

  return guncel_kredi;
end;
$$;

revoke all on function public.kredi_iade_et(uuid, text) from public, anon, authenticated;
grant execute on function public.kredi_iade_et(uuid, text) to service_role;

create or replace function public.rezerve_plani_kaydet(
  hedef_user_id uuid,
  hedef_istek_anahtari text,
  hedef_baslik text,
  hedef_dersler jsonb,
  hedef_gunluk_saat numeric,
  hedef_toplam_kalan_gun integer,
  hedef_genel_strateji text,
  hedef_gunun_ipuclari jsonb,
  hedef_gorevler jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  mevcut_istek record;
  kalan_kredi integer;
  yeni_plan_id uuid;
  yeni_created_at timestamptz;
  kaydedilen_gorevler jsonb;
  sonuc_json jsonb;
begin
  select durum, yanit
  into mevcut_istek
  from private.plan_uretim_istekleri
  where istek_anahtari = hedef_istek_anahtari
    and user_id = hedef_user_id
  for update;

  if not found then
    return null;
  end if;

  if mevcut_istek.durum = 'tamamlandi' and mevcut_istek.yanit is not null then
    return mevcut_istek.yanit;
  end if;

  if mevcut_istek.durum <> 'isleniyor' then
    return null;
  end if;

  select kredi into kalan_kredi
  from public.profiller
  where id = hedef_user_id;

  insert into public.calisma_planlari (
    user_id,
    baslik,
    dersler,
    gunluk_saat,
    toplam_kalan_gun,
    genel_strateji,
    gunun_ipuclari
  )
  values (
    hedef_user_id,
    coalesce(nullif(trim(hedef_baslik), ''), 'Sınav Çalışma Planı'),
    coalesce(hedef_dersler, '[]'::jsonb),
    hedef_gunluk_saat,
    hedef_toplam_kalan_gun,
    hedef_genel_strateji,
    coalesce(hedef_gunun_ipuclari, '{}'::jsonb)
  )
  returning id, created_at into yeni_plan_id, yeni_created_at;

  with eklenenler as (
    insert into public.gunluk_gorevler (
      plan_id,
      user_id,
      tarih,
      ders,
      konu,
      sure_dk,
      odak,
      tamamlandi,
      sira
    )
    select
      yeni_plan_id,
      hedef_user_id,
      (g->>'tarih')::date,
      g->>'ders',
      g->>'konu',
      (g->>'sure_dk')::integer,
      g->>'odak',
      false,
      coalesce((g->>'sira')::integer, 0)
    from jsonb_array_elements(coalesce(hedef_gorevler, '[]'::jsonb)) as g
    returning id, tarih, ders, konu, sure_dk, odak, tamamlandi, sira
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', id,
        'tarih', tarih,
        'ders', ders,
        'konu', konu,
        'sure_dk', sure_dk,
        'odak', odak,
        'tamamlandi', tamamlandi,
        'sira', sira
      )
      order by tarih asc, sira asc
    ),
    '[]'::jsonb
  )
  into kaydedilen_gorevler
  from eklenenler;

  sonuc_json := jsonb_build_object(
    'plan_id', yeni_plan_id,
    'created_at', yeni_created_at,
    'kalan_kredi', kalan_kredi,
    'gorevler', kaydedilen_gorevler
  );

  update private.plan_uretim_istekleri
  set durum = 'tamamlandi',
      plan_id = yeni_plan_id,
      yanit = sonuc_json,
      updated_at = now()
  where istek_anahtari = hedef_istek_anahtari
    and user_id = hedef_user_id;

  return sonuc_json;
end;
$$;

revoke all on function public.rezerve_plani_kaydet(
  uuid, text, text, jsonb, numeric, integer, text, jsonb, jsonb
) from public, anon, authenticated;

grant execute on function public.rezerve_plani_kaydet(
  uuid, text, text, jsonb, numeric, integer, text, jsonb, jsonb
) to service_role;

-- 12. HAFTALIK 10 ÜCRETSİZ KREDİ OTOMATİK YENİLEME (pg_cron — Her Pazartesi 00:00 TR / Pazar 21:00 UTC)
create extension if not exists pg_cron with schema pg_catalog;

create or replace function private.haftalik_kredileri_yenile()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  guncellenen_sayi integer;
begin
  update public.profiller
  set kredi = 10,
      updated_at = now()
  where kredi < 10;

  get diagnostics guncellenen_sayi = row_count;
  return guncellenen_sayi;
end;
$$;

revoke all on function private.haftalik_kredileri_yenile() from public, anon, authenticated;

select cron.schedule(
  'haftalik-kredi-yenileme',
  '0 21 * * 0',
  $$select private.haftalik_kredileri_yenile();$$
);
