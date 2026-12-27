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

  // Bitta to'lov ikki marta kelsa ham muddat bir marta qo'shiladi.
  async function grant({ chargeId, telegramUserId, plan, stars, days }) {
    return transaction(async client => {
      const payment = await client.query(
        `INSERT INTO payments (charge_id,telegram_user_id,plan,stars,days)
         VALUES ($1,$2,$3,$4,$5) ON CONFLICT (charge_id) DO NOTHING`,
        [chargeId, telegramUserId, plan, stars, days]
      );
      if (payment.rowCount) {
        await client.query(
          `INSERT INTO subscriptions (telegram_user_id,expires_at)
           VALUES ($1,NOW()+make_interval(days=>$2::int))
           ON CONFLICT (telegram_user_id) DO UPDATE SET
             expires_at=GREATEST(subscriptions.expires_at,NOW())+make_interval(days=>$2::int),
             updated_at=NOW()`,
          [telegramUserId, days]
        );
      }
      const result = await client.query('SELECT expires_at FROM subscriptions WHERE telegram_user_id=$1', [telegramUserId]);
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
        'UPDATE payments SET refunded_at=NOW() WHERE charge_id=$1 AND refunded_at IS NULL RETURNING telegram_user_id,days',
        [chargeId]
      );
      if (!payment.rowCount) return false;
      await client.query(
        'UPDATE subscriptions SET expires_at=expires_at-make_interval(days=>$2::int),updated_at=NOW() WHERE telegram_user_id=$1',
        [payment.rows[0].telegram_user_id, payment.rows[0].days]
      );
      return true;
    });
  }

  // Bepul limitdan bitta joy band qiladi. Bugun olingan kino qayta sanalmaydi.
  async function reserveDailyView(telegramUserId, contentId, limit) {
    return transaction(async client => {
      // Tez-tez bosishda limitdan oshib ketmaslik uchun foydalanuvchi bo'yicha qulf.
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
