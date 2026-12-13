-- Ensure the admin missing-metadata workflow has its skip-tracking column.
ALTER TABLE contents ADD COLUMN IF NOT EXISTS metadata_skipped JSONB NOT NULL DEFAULT '{}'::jsonb;
