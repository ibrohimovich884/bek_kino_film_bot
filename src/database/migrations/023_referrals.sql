CREATE TABLE IF NOT EXISTS referrals (
  referred_user_id BIGINT PRIMARY KEY REFERENCES users(telegram_user_id) ON DELETE CASCADE,
  inviter_user_id BIGINT NOT NULL REFERENCES users(telegram_user_id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'suspended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  granted_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  suspended_at TIMESTAMPTZ,
  CHECK (inviter_user_id <> referred_user_id),
  CHECK ((status = 'pending' AND granted_at IS NULL AND expires_at IS NULL) OR (status IN ('active', 'suspended') AND granted_at IS NOT NULL AND expires_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_referrals_inviter_active ON referrals(inviter_user_id, expires_at) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_referrals_status_expiry ON referrals(status, expires_at);
