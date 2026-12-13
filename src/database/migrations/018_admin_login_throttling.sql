-- Persist admin login throttling across bot restarts.
CREATE TABLE IF NOT EXISTS admin_login_attempts (
  telegram_user_id BIGINT PRIMARY KEY,
  failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
