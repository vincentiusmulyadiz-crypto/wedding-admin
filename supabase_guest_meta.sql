-- ==============================================================================
-- FILTER ACARA & KATEGORI TAMU UNTUK UNDANGAN
-- Jalankan SEKALI di Supabase -> SQL Editor. Aman diulang. Tidak mengubah/menghapus data.
-- Undangan memanggil fungsi ini untuk tahu acara & kategori SATU tamu, tanpa bisa membaca
-- nomor WA atau data tamu lain (menggantikan pembacaan seluruh konfigurasi yang kini dikunci).
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.get_guest_invitation_meta(
  p_customer_id UUID,
  p_code TEXT DEFAULT NULL,
  p_name TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_all JSONB;
  v_meta JSONB;
BEGIN
  SELECT g.phone::jsonb -> 'guestMeta' INTO v_all
  FROM public.guests g
  WHERE g.customer_id = p_customer_id AND g.code = '__JOYEVER_CONFIG_V1__'
  LIMIT 1;

  -- Kode dulu, lalu nama: sama dengan urutan di dashboard
  v_meta := COALESCE(v_all -> NULLIF(TRIM(p_code), ''), v_all -> NULLIF(LOWER(TRIM(p_name)), ''));
  IF v_meta IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN jsonb_build_object('event_filter', v_meta -> 'event_filter', 'category', v_meta -> 'category');
EXCEPTION WHEN invalid_text_representation THEN
  RETURN NULL; -- konfigurasi rusak: undangan tetap tampil
END;
$$;

REVOKE ALL ON FUNCTION public.get_guest_invitation_meta(UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_guest_invitation_meta(UUID, TEXT, TEXT) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';

-- Hasil yang benar: true | false
SELECT
  has_function_privilege('anon', 'public.get_guest_invitation_meta(uuid, text, text)', 'EXECUTE') AS undangan_bisa_cek_acara,
  has_column_privilege('anon', 'public.guests', 'phone', 'SELECT') AS publik_bisa_baca_nomor;

-- ROLLBACK (jika ingin membatalkan):
-- DROP FUNCTION public.get_guest_invitation_meta(UUID, TEXT, TEXT);
