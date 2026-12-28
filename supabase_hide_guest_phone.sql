-- ==============================================================================
-- SEMBUNYIKAN NOMOR WA TAMU DARI PUBLIK
-- Jalankan SEKALI di Supabase -> SQL Editor. Aman diulang.
-- Tidak mengubah/menghapus data. Dashboard & QR Check-In (login) tetap membaca semua kolom.
-- Undangan (tanpa login) tetap bisa membaca nama & kode tamu, tetapi tidak kolom phone.
-- ==============================================================================
BEGIN;

-- Pengaman: batal otomatis jika ada fungsi publik yang membaca nomor memakai hak akses tamu (akan rusak bila dikunci)
DO $$
DECLARE v_list TEXT;
BEGIN
  SELECT string_agg(p.proname, ', ') INTO v_list
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND NOT p.prosecdef
    AND has_function_privilege('anon', p.oid, 'EXECUTE')
    AND p.prosrc ~* '\m(from|join|update|into)\s+(public\.)?guests\M'
    AND (p.prosrc ~* '\mphone\M' OR p.prosrc ~* 'select\s+(\w+\.)?\*');
  IF v_list IS NOT NULL THEN
    RAISE EXCEPTION 'DIBATALKAN, tidak ada yang berubah. Fungsi ini perlu dicek dulu: %', v_list;
  END IF;
END $$;

GRANT SELECT ON public.guests TO authenticated, service_role;
REVOKE SELECT ON public.guests FROM anon, PUBLIC;
GRANT SELECT (id, customer_id, name, code, created_at, opened_at, max_pax) ON public.guests TO anon;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Hasil yang benar: false | true | true
SELECT
  has_column_privilege('anon', 'public.guests', 'phone', 'SELECT') AS publik_bisa_baca_nomor,
  has_column_privilege('anon', 'public.guests', 'name', 'SELECT') AS undangan_bisa_baca_nama,
  has_column_privilege('authenticated', 'public.guests', 'phone', 'SELECT') AS dashboard_bisa_baca_nomor;

-- ==============================================================================
-- ROLLBACK (jika ingin membatalkan):
-- GRANT SELECT ON public.guests TO anon;
-- NOTIFY pgrst, 'reload schema';
-- ==============================================================================
