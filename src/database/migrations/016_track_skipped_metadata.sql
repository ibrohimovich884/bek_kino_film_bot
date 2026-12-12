-- Track metadata fields intentionally skipped during admin completion.
ALTER TABLE contents ADD COLUMN IF NOT EXISTS metadata_skipped JSONB NOT NULL DEFAULT '{}'::jsonb;
INSERT INTO schema_migrations(version) VALUES ('016_track_skipped_metadata.sql') ON CONFLICT (version) DO NOTHING;
