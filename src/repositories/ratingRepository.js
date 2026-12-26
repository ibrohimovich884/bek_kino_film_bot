function createRatingRepository(pool) {
  async function getSummary(contentId) {
    const result = await pool.query(
      'SELECT ROUND(AVG(rating)::numeric,1) AS average,COUNT(*)::int AS count FROM content_ratings WHERE content_id=$1',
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
      `SELECT c.title,ROUND(AVG(r.rating)::numeric,1) AS average,
         COUNT(r.rating)::int AS count,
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
