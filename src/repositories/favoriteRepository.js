function createFavoriteRepository(pool) {
  async function exists(contentId, telegramUserId) {
    const result = await pool.query(
      'SELECT 1 FROM user_favorites WHERE content_id=$1 AND telegram_user_id=$2',
      [contentId, telegramUserId]
    );
    return result.rowCount > 0;
  }

  async function listByUser(telegramUserId) {
    const result = await pool.query(
      `SELECT c.id,c.title,c.code
       FROM user_favorites f
       JOIN contents c ON c.id=f.content_id
       WHERE f.telegram_user_id=$1 AND c.status='active'
         AND EXISTS (
           SELECT 1 FROM media_variants m
           JOIN content_units u ON u.id=m.content_unit_id
           WHERE u.content_id=c.id AND m.status='available'
         )
       ORDER BY f.created_at DESC
       LIMIT 50`,
      [telegramUserId]
    );
    return result.rows;
  }

  async function remove(contentId, telegramUserId) {
    const result = await pool.query(
      'DELETE FROM user_favorites WHERE telegram_user_id=$1 AND content_id=$2 RETURNING 1',
      [telegramUserId, contentId]
    );
    return result.rowCount > 0;
  }

  async function addIfContentExists(contentId, telegramUserId) {
    const result = await pool.query(
      'INSERT INTO user_favorites (telegram_user_id,content_id) SELECT $1,$2 WHERE EXISTS (SELECT 1 FROM contents WHERE id=$2) ON CONFLICT DO NOTHING RETURNING 1',
      [telegramUserId, contentId]
    );
    return result.rowCount > 0;
  }

  return { exists, listByUser, remove, addIfContentExists };
}

module.exports = { createFavoriteRepository };
