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

  async function recordView(contentId, telegramUserId) {
    await pool.query(
      `WITH history AS (
         INSERT INTO user_watch_history (telegram_user_id,content_id,view_count,last_viewed_at)
         VALUES ($1,$2,1,NOW())
         ON CONFLICT (telegram_user_id,content_id) DO UPDATE SET
           view_count=user_watch_history.view_count+1,last_viewed_at=NOW()
         RETURNING 1
       ), event AS (
         INSERT INTO content_view_events (content_id,telegram_user_id)
         VALUES ($2,$1) RETURNING 1
       ), views AS (
         INSERT INTO content_views (content_id,telegram_user_id,view_count,last_viewed_at)
         VALUES ($2,$1,1,NOW())
         ON CONFLICT (content_id,telegram_user_id) DO UPDATE SET
           view_count=content_views.view_count+1,last_viewed_at=NOW()
         RETURNING 1
       )
       SELECT (SELECT COUNT(*) FROM history) AS history_saved,
              (SELECT COUNT(*) FROM event) AS event_saved,
              (SELECT COUNT(*) FROM views) AS views_saved`,
      [telegramUserId, contentId]
    );
  }

  return { listByUser, clearByUser, recordView };
}

module.exports = { createHistoryRepository };
