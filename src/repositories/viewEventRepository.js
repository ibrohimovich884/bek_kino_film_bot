function createViewEventRepository(pool) {
  // A successful Telegram video delivery updates the per-user history and
  // appends one immutable analytics event in the same SQL statement.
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
       )
       SELECT (SELECT COUNT(*) FROM history) AS history_saved,
              (SELECT COUNT(*) FROM event) AS event_saved`,
      [telegramUserId, contentId]
    );
  }

  return { recordView };
}

module.exports = { createViewEventRepository };
