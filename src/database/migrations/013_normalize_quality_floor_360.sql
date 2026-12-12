-- Normalize all stored video quality labels below 360p to 360p.
-- Existing unique key is (content_unit_id, language, quality); preflight before applying.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM media_variants low
    JOIN media_variants target
      ON target.content_unit_id=low.content_unit_id
     AND target.language=low.language
     AND target.quality='360p'
    WHERE low.quality ~ '^[0-9]+p$'
      AND regexp_replace(low.quality,'p$','')::int < 360
  ) THEN
    RAISE EXCEPTION 'Cannot normalize qualities: a matching 360p variant already exists';
  END IF;
END $$;

UPDATE media_variants
SET quality='360p', updated_at=NOW()
WHERE quality ~ '^[0-9]+p$'
  AND regexp_replace(quality,'p$','')::int < 360;

INSERT INTO schema_migrations(version)
VALUES ('013_normalize_quality_floor_360.sql')
ON CONFLICT (version) DO NOTHING;
