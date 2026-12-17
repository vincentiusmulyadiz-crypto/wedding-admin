-- ==============================================================================
-- SEMBUNYIKAN WEDDING GIFT PER TAMU (fitur khusus akun tertentu, mis. aghni-rafi)
--
-- Dashboard menyimpan tanda di guestMeta[kode].hide_gift (baris __JOYEVER_CONFIG_V1__).
-- Baris konfigurasi itu tertutup untuk publik, jadi undangan memanggil fungsi ini:
-- hanya menjawab true/false untuk SATU kode tamu, tanpa membuka data lain.
-- Aman dijalankan berulang. Rollback: DROP FUNCTION public.guest_hides_gift(UUID, TEXT);
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.guest_hides_gift(p_customer_id UUID, p_code TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_config JSONB;
  v_code TEXT := NULLIF(TRIM(COALESCE(p_code, '')), '');
BEGIN
  IF p_customer_id IS NULL OR v_code IS NULL OR v_code = '__JOYEVER_CONFIG_V1__' THEN
    RETURN FALSE;
  END IF;
  BEGIN
    SELECT phone::jsonb INTO v_config
    FROM guests WHERE customer_id = p_customer_id AND code = '__JOYEVER_CONFIG_V1__' LIMIT 1;
  EXCEPTION WHEN others THEN
    RETURN FALSE; -- JSON rusak: Gift tetap tampil
  END;
  RETURN COALESCE((v_config->'guestMeta'->v_code->>'hide_gift')::boolean, FALSE);
EXCEPTION WHEN others THEN
  RETURN FALSE;
END;
$$;

GRANT EXECUTE ON FUNCTION public.guest_hides_gift(UUID, TEXT) TO anon, authenticated;
