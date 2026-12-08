ALTER TABLE users
  ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS start_count INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS content_views (
  content_id INTEGER NOT NULL REFERENCES contents(id) ON DELETE CASCADE,
  telegram_user_id BIGINT NOT NULL,
  view_count INTEGER NOT NULL DEFAULT 1,
  first_viewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_viewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (content_id, telegram_user_id)
);

CREATE INDEX IF NOT EXISTS idx_content_views_content ON content_views(content_id);
CREATE INDEX IF NOT EXISTS idx_content_views_last_viewed ON content_views(last_viewed_at DESC);
