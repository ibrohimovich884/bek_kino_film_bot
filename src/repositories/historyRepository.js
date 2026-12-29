function createHistoryRepository(pool) {
  async function listByUser(telegramUserId) {
    const result = await pool.query(
      `SELECT c.id,c.title,c.code,h.last_viewed_at,h.view_count
       FROM user_watch_history h
       JOIN contents c ON c.id=h.content_id
       WHERE h.telegram_user_id=$1 AND c.status='active'
         AND EXISTS (
           SELECT 1 FROM media_variants m
           JOIN content_units u ON u.id=m.content_unit_id
           WHERE u.content_id=c.id AND m.status='available'
         )
       ORDER BY h.last_viewed_at DESC
       LIMIT 30`,
      [telegramUserId]
    );
    return result.rows;
  }

  async function clearByUser(telegramUserId) {
    await pool.query('DELETE FROM user_watch_history WHERE telegram_user_id=$1', [telegramUserId]);
  }

  return { listByUser, clearByUser };
}

module.exports = { createHistoryRepository };
