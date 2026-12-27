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
         (SELECT COUNT(*)::int FROM user_watch_history h
          WHERE h.telegram_user_id=u.telegram_user_id) AS watched_count,
         (SELECT COALESCE(SUM(h.view_count),0)::int FROM user_watch_history h
          WHERE h.telegram_user_id=u.telegram_user_id) AS total_views,
         (SELECT COUNT(*)::int FROM user_favorites f
          WHERE f.telegram_user_id=u.telegram_user_id) AS favorites_count,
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
