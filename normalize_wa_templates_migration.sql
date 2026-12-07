-- One-time migration: normalize line breaks and invisible characters in saved WhatsApp templates
-- Target: auth.users.raw_user_meta_data -> 'wa_templates_v3'
-- Run once in Supabase SQL Editor. Idempotent (safe to re-run).

CREATE OR REPLACE FUNCTION pg_temp.normalize_line_breaks(input_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT regexp_replace(
    regexp_replace(
      regexp_replace(
        coalesce(input_text, ''),
        E'[\u200B\uFEFF]',
        '',
        'g'
      ),
      E'\r\n|\r|\u2028|\u2029|\u000B|\u0085',
      E'\n',
      'g'
    ),
    E'[ \t]+(\n|$)',
    E'\\1',
    'g'
  );
$$;

UPDATE auth.users u
SET raw_user_meta_data = jsonb_set(
  u.raw_user_meta_data,
  '{wa_templates_v3}',
  (
    SELECT jsonb_object_agg(
      kv.key,
      CASE
        WHEN jsonb_typeof(kv.value) = 'string'
          THEN to_jsonb(pg_temp.normalize_line_breaks(kv.value #>> '{}'))
        ELSE kv.value
      END
    )
    FROM jsonb_each(u.raw_user_meta_data->'wa_templates_v3') AS kv(key, value)
  ),
  true
)
WHERE u.raw_user_meta_data ? 'wa_templates_v3'
  AND jsonb_typeof(u.raw_user_meta_data->'wa_templates_v3') = 'object'
  AND EXISTS (
    SELECT 1
    FROM jsonb_each(u.raw_user_meta_data->'wa_templates_v3') AS kv(key, value)
    WHERE jsonb_typeof(kv.value) = 'string'
      AND (kv.value #>> '{}') IS DISTINCT FROM pg_temp.normalize_line_breaks(kv.value #>> '{}')
  );
