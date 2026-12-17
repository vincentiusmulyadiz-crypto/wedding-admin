-- =====================================================================
-- Joyever · Konfirmasi Hadiah Pernikahan (Amplop Digital)
-- Jalankan SEKALI di Supabase → SQL Editor (project yang sama dengan RSVP).
-- Aman dijalankan ulang (idempotent).
--
-- Privasi:
--   • Tabel dikunci RLS → tamu (anon) TIDAK bisa membaca
--     nama/nominal tamu lain.
--   • Tamu hanya bisa: mengirim konfirmasi (submit_gift_confirmation)
--     dan melihat TOTAL + jumlah konfirmasi (gift_confirmation_total).
--   • Mempelai (pemilik undangan) & admin melihat rincian per tamu di
--     RSVP Dashboard → tab Tanda Kasih (aktifkan toggle di Kelola Undangan).
--   • Terpisah dari fitur 'Sembunyikan Wedding Gift' per tamu (guestMeta.hide_gift).
-- =====================================================================

create table if not exists public.gift_confirmations (
  id            uuid primary key default gen_random_uuid(),
  customer_id   uuid not null references public.customers(id) on delete cascade,
  name          text not null check (char_length(btrim(name)) between 2 and 80),
  amount        bigint not null check (amount between 1000 and 1000000000),
  account_label text not null check (char_length(account_label) between 2 and 120),
  guest_param   text check (guest_param is null or char_length(guest_param) <= 200),
  created_at    timestamptz not null default now()
);

create index if not exists gift_confirmations_customer_idx
  on public.gift_confirmations (customer_id, created_at desc);

alter table public.gift_confirmations enable row level security;
revoke all on public.gift_confirmations from anon, authenticated;

-- Dashboard: pemilik undangan & admin boleh MELIHAT dan MENGHAPUS (data uji / ganda)
grant select, delete on public.gift_confirmations to authenticated;

drop policy if exists "gift_confirmations: owner or admin read" on public.gift_confirmations;
create policy "gift_confirmations: owner or admin read"
on public.gift_confirmations for select to authenticated
using (
  public.is_admin() or exists (
    select 1 from public.customers c
    where c.id = gift_confirmations.customer_id and c.owner_id = auth.uid()
  )
);

drop policy if exists "gift_confirmations: owner or admin delete" on public.gift_confirmations;
create policy "gift_confirmations: owner or admin delete"
on public.gift_confirmations for delete to authenticated
using (
  public.is_admin() or exists (
    select 1 from public.customers c
    where c.id = gift_confirmations.customer_id and c.owner_id = auth.uid()
  )
);

-- Kirim konfirmasi hadiah (dipanggil dari undangan)
create or replace function public.submit_gift_confirmation(
  p_customer_id uuid,
  p_name        text,
  p_amount      bigint,
  p_account     text,
  p_guest_param text default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_customer_id is null then
    raise exception 'customer_id wajib diisi';
  end if;

  -- Batasi spam sederhana: maks 5 konfirmasi per nama per undangan per jam
  if (
    select count(*) from public.gift_confirmations
    where customer_id = p_customer_id
      and lower(btrim(name)) = lower(btrim(p_name))
      and created_at > now() - interval '1 hour'
  ) >= 5 then
    raise exception 'Terlalu banyak konfirmasi, coba lagi nanti';
  end if;

  insert into public.gift_confirmations (customer_id, name, amount, account_label, guest_param)
  values (p_customer_id, btrim(p_name), p_amount, btrim(p_account), nullif(btrim(p_guest_param), ''));
end;
$$;

-- Total hadiah terkumpul (publik, tanpa rincian per tamu)
create or replace function public.gift_confirmation_total(p_customer_id uuid)
returns table (total bigint, guests integer)
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(amount), 0)::bigint, count(*)::integer
  from public.gift_confirmations
  where customer_id = p_customer_id;
$$;

grant execute on function public.submit_gift_confirmation(uuid, text, bigint, text, text) to anon, authenticated;
grant execute on function public.gift_confirmation_total(uuid) to anon, authenticated;

-- Rollback:
-- drop function if exists public.submit_gift_confirmation(uuid, text, bigint, text, text);
-- drop function if exists public.gift_confirmation_total(uuid);
-- drop table if exists public.gift_confirmations;

-- Contoh melihat rincian (jalankan di SQL Editor sebagai admin):
-- select name, amount, account_label, created_at
-- from public.gift_confirmations
-- where customer_id = 'ad2b4de7-58e8-4b3b-981c-f8d09c4af313'
-- order by created_at desc;
