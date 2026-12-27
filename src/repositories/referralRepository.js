function createReferralRepository(pool) {
  async function createPending({ inviterUserId, referredUserId }) {
    if (!inviterUserId || !referredUserId || Number(inviterUserId) === Number(referredUserId)) return null;
    const result = await pool.query(
      'INSERT INTO referrals (inviter_user_id,referred_user_id) ' +
      'SELECT $1,$2 WHERE EXISTS (SELECT 1 FROM users WHERE telegram_user_id=$1) ' +
      'ON CONFLICT (referred_user_id) DO NOTHING RETURNING inviter_user_id,referred_user_id,status',
      [inviterUserId, referredUserId]
    );
    return result.rows[0] || null;
  }

  async function activatePending(referredUserId) {
    const result = await pool.query(
      `WITH activated AS (
         UPDATE referrals
         SET status='active',granted_at=NOW(),expires_at=NOW()+INTERVAL '7 days'
         WHERE referred_user_id=$1 AND status='pending'
         RETURNING referred_user_id,inviter_user_id,granted_at,expires_at
       )
       INSERT INTO user_subscription_events
         (telegram_user_id,event_type,source,plan,starts_at,expires_at,reference_id,details)
       SELECT inviter_user_id,'granted','referral','referral_7_days',
              granted_at,expires_at,referred_user_id::text,
              jsonb_build_object('referred_user_id',referred_user_id)
       FROM activated
       RETURNING telegram_user_id AS inviter_user_id,expires_at`,
      [referredUserId]
    );
    return result.rows[0] || null;
  }

  async function suspendByReferredUser(referredUserId) {
    const result = await pool.query(
      `WITH suspended AS (
         UPDATE referrals SET status='suspended',suspended_at=NOW()
         WHERE referred_user_id=$1 AND status='active' AND expires_at>NOW()
         RETURNING referred_user_id,inviter_user_id,expires_at
       )
       INSERT INTO user_subscription_events
         (telegram_user_id,event_type,source,plan,expires_at,reference_id,details)
       SELECT inviter_user_id,'suspended','referral','referral_7_days',
              expires_at,referred_user_id::text,
              jsonb_build_object('referred_user_id',referred_user_id)
       FROM suspended
       RETURNING telegram_user_id AS inviter_user_id,expires_at`,
      [referredUserId]
    );
    return result.rows[0] || null;
  }

  async function reactivateByReferredUser(referredUserId) {
    const result = await pool.query(
      `WITH reactivated AS (
         UPDATE referrals SET status='active',suspended_at=NULL
         WHERE referred_user_id=$1 AND status='suspended' AND expires_at>NOW()
         RETURNING referred_user_id,inviter_user_id,expires_at
       )
       INSERT INTO user_subscription_events
         (telegram_user_id,event_type,source,plan,starts_at,expires_at,reference_id,details)
       SELECT inviter_user_id,'resumed','referral','referral_7_days',
              NOW(),expires_at,referred_user_id::text,
              jsonb_build_object('referred_user_id',referred_user_id)
       FROM reactivated
       RETURNING telegram_user_id AS inviter_user_id,expires_at`,
      [referredUserId]
    );
    return result.rows[0] || null;
  }

  async function getSummary(inviterUserId) {
    const result = await pool.query(
      "SELECT COUNT(*)::int AS total, " +
      "COUNT(*) FILTER (WHERE status='active' AND expires_at>NOW())::int AS active, " +
      "COUNT(*) FILTER (WHERE status='pending')::int AS pending " +
      "FROM referrals WHERE inviter_user_id=$1",
      [inviterUserId]
    );
    return result.rows[0] || { total: 0, active: 0, pending: 0 };
  }

  return { createPending, activatePending, suspendByReferredUser, reactivateByReferredUser, getSummary };
}

module.exports = { createReferralRepository };
