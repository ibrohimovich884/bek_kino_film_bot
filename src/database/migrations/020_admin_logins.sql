-- Admin kirishi bot qayta ishga tushganda ham saqlanadi.
CREATE TABLE IF NOT EXISTS admin_logins (
  telegram_user_id BIGINT PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL
);
