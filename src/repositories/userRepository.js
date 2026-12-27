function createUserRepository(pool) {
  async function touch({ telegramUserId, firstName, username }) {
    await pool.query(
      `INSERT INTO users (telegram_user_id,first_name,username) VALUES ($1,$2,$3)
       ON CONFLICT (telegram_user_id) DO UPDATE SET
         first_name=EXCLUDED.first_name,username=EXCLUDED.username,last_seen_at=NOW()`,
      [telegramUserId, firstName || null, username || null]
    );
  }

  async function registerStart({ telegramUserId, firstName, username }) {
    const inserted = await pool.query(
      `INSERT INTO users (telegram_user_id,first_name,username,started_at,start_count)
       VALUES ($1,$2,$3,NOW(),1)
       ON CONFLICT (telegram_user_id) DO NOTHING
       RETURNING telegram_user_id`,
      [telegramUserId, firstName || null, username || null]
    );
    if (inserted.rowCount) return true;

    await pool.query(
      `UPDATE users SET first_name=$2,username=$3,last_seen_at=NOW(),
         started_at=COALESCE(started_at,NOW()),start_count=start_count+1
       WHERE telegram_user_id=$1`,
      [telegramUserId, firstName || null, username || null]
    );
    return false;
  }

  async function getProfileSummary(telegramUserId) {
    const result = await pool.query(
      `SELECT
         u.telegram_user_id,
         u.first_name,
         u.username,
         COALESCE(u.started_at, u.first_seen_at) AS joined_at,
         u.last_seen_at,
         u.start_count,
         (SELECT COUNT(DISTINCT e.content_id)::int FROM content_view_events e
          WHERE e.telegram_user_id=u.telegram_user_id) AS watched_count,
         (SELECT COUNT(*)::int FROM content_view_events e
          WHERE e.telegram_user_id=u.telegram_user_id) AS total_views,
         (SELECT COUNT(*)::int FROM user_favorites f
          WHERE f.telegram_user_id=u.telegram_user_id) AS favorites_count,
         (SELECT COALESCE(ARRAY_AGG(g.genre_name ORDER BY g.favorite_count DESC,g.genre_name),ARRAY[]::text[])
          FROM (
            SELECT cat.name AS genre_name,COUNT(DISTINCT f.content_id)::int AS favorite_count
            FROM user_favorites f
            JOIN content_categories cc ON cc.content_id=f.content_id
            JOIN categories cat ON cat.id=cc.category_id
            WHERE f.telegram_user_id=u.telegram_user_id
            GROUP BY cat.name
            ORDER BY favorite_count DESC,cat.name
            LIMIT 3
          ) g) AS favorite_genres,
         CASE
           WHEN EXISTS (SELECT 1 FROM subscriptions s WHERE s.telegram_user_id=u.telegram_user_id AND s.expires_at>NOW())
             OR EXISTS (SELECT 1 FROM referrals r WHERE r.inviter_user_id=u.telegram_user_id AND r.status='active' AND r.expires_at>NOW())
           THEN 'premium' ELSE 'free'
         END AS subscription_type,
         CASE
           WHEN EXISTS (SELECT 1 FROM subscriptions s WHERE s.telegram_user_id=u.telegram_user_id AND s.expires_at>NOW())
             AND EXISTS (SELECT 1 FROM referrals r WHERE r.inviter_user_id=u.telegram_user_id AND r.status='active' AND r.expires_at>NOW())
           THEN 'mixed'
           WHEN EXISTS (SELECT 1 FROM subscriptions s WHERE s.telegram_user_id=u.telegram_user_id AND s.expires_at>NOW())
           THEN 'payment'
           WHEN EXISTS (SELECT 1 FROM referrals r WHERE r.inviter_user_id=u.telegram_user_id AND r.status='active' AND r.expires_at>NOW())
           THEN 'referral'
           ELSE NULL
         END AS subscription_source,
         (SELECT COUNT(*)::int FROM user_subscription_events e
          WHERE e.telegram_user_id=u.telegram_user_id) AS subscription_event_count,
         (SELECT COUNT(*)::int FROM content_ratings r
          WHERE r.telegram_user_id=u.telegram_user_id) AS ratings_count,
         (SELECT ROUND(AVG(r.rating)::numeric,1) FROM content_ratings r
          WHERE r.telegram_user_id=u.telegram_user_id) AS average_rating
       FROM users u
       WHERE u.telegram_user_id=$1`,
      [telegramUserId]
    );
    return result.rows[0] || null;
  }

  async function logSearch({ telegramUserId, contentId, searchedValue, found }) {
    await pool.query(
      'INSERT INTO search_logs (telegram_user_id,content_id,searched_value,found) VALUES ($1,$2,$3,$4)',
      [telegramUserId, contentId || null, searchedValue, Boolean(found)]
    );
  }

  return { touch, registerStart, getProfileSummary, logSearch };
}

module.exports = { createUserRepository };
