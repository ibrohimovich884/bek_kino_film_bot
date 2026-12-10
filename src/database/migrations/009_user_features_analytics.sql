CREATE TABLE IF NOT EXISTS user_favorites (
  telegram_user_id BIGINT NOT NULL REFERENCES users(telegram_user_id) ON DELETE CASCADE,
  content_id INTEGER NOT NULL REFERENCES contents(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (telegram_user_id, content_id)
);
CREATE INDEX IF NOT EXISTS idx_user_favorites_user_created
  ON user_favorites(telegram_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS user_watch_history (
  telegram_user_id BIGINT NOT NULL REFERENCES users(telegram_user_id) ON DELETE CASCADE,
  content_id INTEGER NOT NULL REFERENCES contents(id) ON DELETE CASCADE,
  view_count INTEGER NOT NULL DEFAULT 1,
  last_viewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (telegram_user_id, content_id)
);
CREATE INDEX IF NOT EXISTS idx_watch_history_user_recent
  ON user_watch_history(telegram_user_id, last_viewed_at DESC);

CREATE TABLE IF NOT EXISTS content_view_events (
  id BIGSERIAL PRIMARY KEY,
  content_id INTEGER NOT NULL REFERENCES contents(id) ON DELETE CASCADE,
  telegram_user_id BIGINT NOT NULL REFERENCES users(telegram_user_id) ON DELETE CASCADE,
  viewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_view_events_viewed_at ON content_view_events(viewed_at DESC);
CREATE INDEX IF NOT EXISTS idx_view_events_content_viewed ON content_view_events(content_id, viewed_at DESC);
