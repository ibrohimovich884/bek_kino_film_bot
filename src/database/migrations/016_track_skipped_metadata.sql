-- Track metadata fields intentionally skipped during admin completion.
-- The migration runner records this filename after the SQL succeeds.
ALTER TABLE contents ADD COLUMN IF NOT EXISTS metadata_skipped JSONB NOT NULL DEFAULT '{}'::jsonb;
