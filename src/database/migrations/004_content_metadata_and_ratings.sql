-- Film metadata and user-submitted BEK ratings.
ALTER TABLE contents
  ADD COLUMN IF NOT EXISTS age_rating VARCHAR(10),
  ADD COLUMN IF NOT EXISTS duration_minutes INTEGER,
  ADD COLUMN IF NOT EXISTS studio VARCHAR(150);

ALTER TABLE contents
  ADD CONSTRAINT contents_age_rating_format
  CHECK (age_rating IS NULL OR age_rating ~ '^(0|[1-9]|1[0-8])\\+$')
  NOT VALID;

ALTER TABLE contents
  ADD CONSTRAINT contents_duration_minutes_positive
  CHECK (duration_minutes IS NULL OR duration_minutes BETWEEN 1 AND 600)
  NOT VALID;

CREATE TABLE IF NOT EXISTS content_ratings (
  content_id INTEGER NOT NULL REFERENCES contents(id) ON DELETE CASCADE,
  telegram_user_id BIGINT NOT NULL,
  rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 10),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (content_id, telegram_user_id)
);

CREATE INDEX IF NOT EXISTS idx_content_ratings_content
  ON content_ratings(content_id);
