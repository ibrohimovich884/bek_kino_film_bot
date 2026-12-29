function createRatingRepository(pool) {
  async function getSummary(contentId) {
    const result = await pool.query(
      'SELECT CASE WHEN COUNT(DISTINCT telegram_user_id)>=10 THEN ROUND(AVG(rating)::numeric,1) ELSE NULL END AS average,COUNT(DISTINCT telegram_user_id)::int AS count FROM content_ratings WHERE content_id=$1',
      [contentId]
    );
    return result.rows[0];
  }

  async function getUserRating(contentId, telegramUserId) {
    const result = await pool.query(
      'SELECT rating FROM content_ratings WHERE content_id=$1 AND telegram_user_id=$2',
      [contentId, telegramUserId]
    );
    return result.rows[0] || null;
  }

  async function getPromptDetails(contentId, telegramUserId) {
    const result = await pool.query(
      `SELECT c.title,
         CASE WHEN COUNT(DISTINCT r.telegram_user_id)>=10 THEN ROUND(AVG(r.rating)::numeric,1) ELSE NULL END AS average,
         CASE WHEN COUNT(DISTINCT r.telegram_user_id)>=10 THEN COUNT(DISTINCT r.telegram_user_id)::int ELSE 0 END AS count,
         MAX(r.rating) FILTER (WHERE r.telegram_user_id=$2) AS my_rating
       FROM contents c
       LEFT JOIN content_ratings r ON r.content_id=c.id
       WHERE c.id=$1 AND c.status='active'
       GROUP BY c.id`,
      [contentId, telegramUserId]
    );
    return result.rows[0] || null;
  }

  async function saveRating(contentId, telegramUserId, rating) {
    await pool.query(
      `INSERT INTO content_ratings (content_id,telegram_user_id,rating)
       VALUES ($1,$2,$3)
       ON CONFLICT (content_id,telegram_user_id)
       DO UPDATE SET rating=EXCLUDED.rating,updated_at=NOW()`,
      [contentId, telegramUserId, rating]
    );
  }

  async function getActiveContentTitle(contentId) {
    const result = await pool.query(
      "SELECT title FROM contents WHERE id=$1 AND status='active'",
      [contentId]
    );
    return result.rows[0] || null;
  }

  return { getSummary, getUserRating, getPromptDetails, saveRating, getActiveContentTitle };
}

module.exports = { createRatingRepository };
