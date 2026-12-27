CREATE TABLE IF NOT EXISTS subscriptions (
  telegram_user_id BIGINT PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payments (
  charge_id TEXT PRIMARY KEY,
  telegram_user_id BIGINT NOT NULL,
  plan TEXT NOT NULL,
  stars INTEGER NOT NULL,
  days INTEGER NOT NULL,
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  refunded_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(telegram_user_id, paid_at DESC);

-- Bepul foydalanuvchining kunlik limiti (kun Toshkent vaqti bo'yicha).
CREATE TABLE IF NOT EXISTS daily_views (
  telegram_user_id BIGINT NOT NULL,
  view_date DATE NOT NULL,
  content_id INTEGER NOT NULL,
  PRIMARY KEY (telegram_user_id, view_date, content_id)
);
