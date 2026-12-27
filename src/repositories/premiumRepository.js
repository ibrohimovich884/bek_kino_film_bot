const TODAY = "(NOW() AT TIME ZONE 'Asia/Tashkent')::date";

function createPremiumRepository(pool) {
  async function transaction(work) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async function getActiveUntil(telegramUserId) {
    const result = await pool.query(
      "SELECT MAX(expires_at) AS expires_at FROM (" +
      "SELECT expires_at FROM subscriptions WHERE telegram_user_id=$1 AND expires_at>NOW() " +
      "UNION ALL " +
      "SELECT expires_at FROM referrals WHERE inviter_user_id=$1 AND status='active' AND expires_at>NOW()" +
      ") AS active_entitlements",
      [telegramUserId]
    );
    return result.rows[0]?.expires_at || null;
  }

  async function grant({ chargeId, telegramUserId, plan, stars, days }) {
    return transaction(async client => {
      // A user can receive multiple distinct successful payments concurrently.
      // Serialize grants per Telegram user before checking the existing expiry.
      await client.query(
        'SELECT pg_advisory_xact_lock(7002, hashtext($1::text))',
        [String(telegramUserId)]
      );

      const payment = await client.query(
        `INSERT INTO payments (charge_id,telegram_user_id,plan,stars,days)
         VALUES ($1,$2,$3,$4,$5) ON CONFLICT (charge_id) DO NOTHING`,
        [chargeId, telegramUserId, plan, stars, days]
      );

      if (!payment.rowCount) {
        // Telegram may redeliver successful_payment. It is idempotent only when
        // the charge still belongs to exactly the same user and order details.
        const existing = await client.query(
          'SELECT telegram_user_id,plan,stars,days FROM payments WHERE charge_id=$1 FOR UPDATE',
          [chargeId]
        );
        const saved = existing.rows[0];
        if (!saved ||
            String(saved.telegram_user_id) !== String(telegramUserId) ||
            saved.plan !== plan ||
            Number(saved.stars) !== Number(stars) ||
            Number(saved.days) !== Number(days)) {
          throw new Error('Payment charge ID already exists with different order details');
        }
      } else {
        const previous = await client.query(
          'SELECT expires_at FROM subscriptions WHERE telegram_user_id=$1 FOR UPDATE',
          [telegramUserId]
        );
        const previousExpiry = previous.rows[0]?.expires_at || null;

        const updated = await client.query(
          `INSERT INTO subscriptions (telegram_user_id,expires_at)
           VALUES ($1,NOW()+make_interval(days=>$2::int))
           ON CONFLICT (telegram_user_id) DO UPDATE SET
             expires_at=GREATEST(subscriptions.expires_at,NOW())+make_interval(days=>$2::int),
             updated_at=NOW()
           RETURNING expires_at`,
          [telegramUserId, days]
        );

        await client.query(
          `INSERT INTO user_subscription_events
           (telegram_user_id,event_type,source,plan,starts_at,expires_at,reference_id,details)
           VALUES ($1,$2,'payment',$3,
             GREATEST(COALESCE($4::timestamptz,NOW()),NOW()),$5,$6,$7::jsonb)`,
          [
            telegramUserId,
            previousExpiry && new Date(previousExpiry) > new Date() ? 'renewed' : 'activated',
            plan,
            previousExpiry,
            updated.rows[0].expires_at,
            chargeId,
            JSON.stringify({ stars, days })
          ]
        );
      }

      const result = await client.query(
        'SELECT expires_at FROM subscriptions WHERE telegram_user_id=$1',
        [telegramUserId]
      );
      return result.rows[0]?.expires_at || null;
    });
  }

  async function findPayment(chargeId) {
    const result = await pool.query('SELECT * FROM payments WHERE charge_id=$1', [chargeId]);
    return result.rows[0] || null;
  }

  async function lastPayment(telegramUserId) {
    const result = await pool.query(
      'SELECT * FROM payments WHERE telegram_user_id=$1 ORDER BY paid_at DESC LIMIT 1',
      [telegramUserId]
    );
    return result.rows[0] || null;
  }

  async function markRefunded(chargeId) {
    return transaction(async client => {
      const payment = await client.query(
        'UPDATE payments SET refunded_at=NOW() WHERE charge_id=$1 AND refunded_at IS NULL RETURNING telegram_user_id,days,plan,stars',
        [chargeId]
      );
      if (!payment.rowCount) return false;

      const item = payment.rows[0];
      await client.query(
        'UPDATE subscriptions SET expires_at=GREATEST(expires_at-make_interval(days=>$2::int),NOW()),updated_at=NOW() WHERE telegram_user_id=$1',
        [item.telegram_user_id, item.days]
      );
      await client.query(
        `INSERT INTO user_subscription_events
         (telegram_user_id,event_type,source,plan,reference_id,details)
         VALUES ($1,'refunded','payment',$2,$3,$4::jsonb)`,
        [item.telegram_user_id, item.plan, chargeId, JSON.stringify({ stars: item.stars, days: item.days })]
      );
      return true;
    });
  }

  async function reserveDailyView(telegramUserId, contentId, limit) {
    return transaction(async client => {
      await client.query('SELECT pg_advisory_xact_lock(7001, hashtext($1::text))', [String(telegramUserId)]);
      const today = await client.query(
        `SELECT content_id FROM daily_views WHERE telegram_user_id=$1 AND view_date=${TODAY}`,
        [telegramUserId]
      );
      if (today.rows.some(row => Number(row.content_id) === Number(contentId))) return { allowed: true, reserved: false };
      if (today.rows.length >= limit) return { allowed: false, reserved: false };
      await client.query(
        `INSERT INTO daily_views (telegram_user_id,view_date,content_id) VALUES ($1,${TODAY},$2)`,
        [telegramUserId, contentId]
      );
      return { allowed: true, reserved: true };
    });
  }

  async function releaseDailyView(telegramUserId, contentId) {
    await pool.query(
      `DELETE FROM daily_views WHERE telegram_user_id=$1 AND view_date=${TODAY} AND content_id=$2`,
      [telegramUserId, contentId]
    );
  }

  return { getActiveUntil, grant, findPayment, lastPayment, markRefunded, reserveDailyView, releaseDailyView };
}

module.exports = { createPremiumRepository };
