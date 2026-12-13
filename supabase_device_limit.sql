-- ==============================================================================
-- BATAS PERANGKAT UNDANGAN (Nonaktif / 1 / 2 perangkat)
-- Jalankan SEKALI di Supabase -> SQL Editor. Aman diulang.
-- Hanya MENAMBAH tabel & fungsi baru; tabel guests / rsvps / customers tidak diubah.
-- Pengaturan dibaca dari baris konfigurasi dashboard (__JOYEVER_CONFIG_V1__ -> "deviceLimit").
-- ==============================================================================

-- 1. Catatan perangkat per tamu (dikunci lewat kode tamu, jadi aman walau daftar tamu disimpan ulang)
CREATE TABLE IF NOT EXISTS public.guest_devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  guest_code TEXT NOT NULL,
  device_id TEXT NOT NULL,
  user_agent TEXT,
  first_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (customer_id, guest_code, device_id)
);
CREATE INDEX IF NOT EXISTS idx_guest_devices_lookup ON public.guest_devices(customer_id, guest_code);

-- 2. Keamanan: tamu (anon) TIDAK bisa membaca/mengubah tabel ini langsung.
--    Pemilik akun & admin boleh melihat dan menghapus (= tombol Reset di dashboard).
ALTER TABLE public.guest_devices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "guest_devices: owner or admin read" ON public.guest_devices;
CREATE POLICY "guest_devices: owner or admin read"
ON public.guest_devices FOR SELECT TO authenticated
USING (
  public.is_admin() OR EXISTS (
    SELECT 1 FROM public.customers c
    WHERE c.id = guest_devices.customer_id AND c.owner_id = auth.uid()
  )
);

DROP POLICY IF EXISTS "guest_devices: owner or admin reset" ON public.guest_devices;
CREATE POLICY "guest_devices: owner or admin reset"
ON public.guest_devices FOR DELETE TO authenticated
USING (
  public.is_admin() OR EXISTS (
    SELECT 1 FROM public.customers c
    WHERE c.id = guest_devices.customer_id AND c.owner_id = auth.uid()
  )
);

-- 3. Penjaga pintu: dipanggil undangan saat dibuka.
--    Hasil: {"allowed": true/false, "reason": "...", "limit": n, "used": n}
--    reason: off | group | known | registered | full | no_code | unknown_code
CREATE OR REPLACE FUNCTION public.check_invitation_access(
  p_customer_id UUID,
  p_code TEXT,
  p_device_id TEXT,
  p_user_agent TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_config JSONB := '{}'::jsonb;
  v_limit INT := 0;
  v_code TEXT := NULLIF(TRIM(COALESCE(p_code, '')), '');
  v_device TEXT := LEFT(NULLIF(TRIM(COALESCE(p_device_id, '')), ''), 64);
  v_phone TEXT;
  v_found BOOLEAN := FALSE;
  v_used INT;
BEGIN
  IF p_customer_id IS NULL THEN
    RETURN jsonb_build_object('allowed', true, 'reason', 'off', 'limit', 0, 'used', 0);
  END IF;

  -- Baca pengaturan dari dashboard (JSON rusak = dianggap nonaktif, undangan tetap terbuka)
  BEGIN
    SELECT phone::jsonb INTO v_config
    FROM guests WHERE customer_id = p_customer_id AND code = '__JOYEVER_CONFIG_V1__' LIMIT 1;
  EXCEPTION WHEN others THEN
    v_config := '{}'::jsonb;
  END;
  IF COALESCE(v_config->>'deviceLimit', '') ~ '^[0-9]+$' THEN
    v_limit := (v_config->>'deviceLimit')::int;
  END IF;

  IF v_limit <= 0 THEN
    RETURN jsonb_build_object('allowed', true, 'reason', 'off', 'limit', 0, 'used', 0);
  END IF;

  -- Fitur aktif: link tanpa kode ditolak
  IF v_code IS NULL OR v_code = '__JOYEVER_CONFIG_V1__' THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'no_code', 'limit', v_limit, 'used', 0);
  END IF;

  SELECT TRUE, phone INTO v_found, v_phone
  FROM guests WHERE customer_id = p_customer_id AND code = v_code LIMIT 1;

  IF NOT COALESCE(v_found, FALSE) THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'unknown_code', 'limit', v_limit, 'used', 0);
  END IF;

  -- Link grup WhatsApp: tidak pernah dibatasi (dikenali dari data, bukan dari &g=1 di URL)
  IF v_phone = 'GROUP_WA'
     OR COALESCE(v_config->'guestMeta'->v_code->>'is_group', 'false') = 'true' THEN
    RETURN jsonb_build_object('allowed', true, 'reason', 'group', 'limit', v_limit, 'used', 0);
  END IF;

  IF v_device IS NULL THEN
    -- Tanpa ID perangkat tidak bisa dihitung; biarkan terbuka agar tamu resmi tidak terkunci
    RETURN jsonb_build_object('allowed', true, 'reason', 'known', 'limit', v_limit, 'used', 0);
  END IF;

  -- Kunci per tamu agar dua HP yang membuka bersamaan tidak sama-sama lolos
  PERFORM pg_advisory_xact_lock(hashtext(p_customer_id::text || ':' || v_code));

  UPDATE guest_devices SET last_seen = NOW()
  WHERE customer_id = p_customer_id AND guest_code = v_code AND device_id = v_device;
  IF FOUND THEN
    SELECT COUNT(*) INTO v_used FROM guest_devices WHERE customer_id = p_customer_id AND guest_code = v_code;
    RETURN jsonb_build_object('allowed', true, 'reason', 'known', 'limit', v_limit, 'used', v_used);
  END IF;

  SELECT COUNT(*) INTO v_used FROM guest_devices WHERE customer_id = p_customer_id AND guest_code = v_code;
  IF v_used >= v_limit THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'full', 'limit', v_limit, 'used', v_used);
  END IF;

  INSERT INTO guest_devices (customer_id, guest_code, device_id, user_agent)
  VALUES (p_customer_id, v_code, v_device, LEFT(p_user_agent, 200))
  ON CONFLICT (customer_id, guest_code, device_id) DO UPDATE SET last_seen = NOW();

  RETURN jsonb_build_object('allowed', true, 'reason', 'registered', 'limit', v_limit, 'used', v_used + 1);
END;
$$;

GRANT EXECUTE ON FUNCTION public.check_invitation_access(UUID, TEXT, TEXT, TEXT) TO anon, authenticated;

-- ==============================================================================
-- ROLLBACK (jika ingin membatalkan fitur sepenuhnya):
-- DROP FUNCTION IF EXISTS public.check_invitation_access(UUID, TEXT, TEXT, TEXT);
-- DROP TABLE IF EXISTS public.guest_devices;
-- ==============================================================================
