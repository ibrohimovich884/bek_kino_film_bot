-- 025: consolidate view analytics on user_watch_history + content_view_events.
-- Preserve legacy aggregate counts as synthetic events before removing content_views.
-- Exact timestamps for pre-event-era views were never stored; those backfilled events
-- use the legacy last_viewed_at timestamp.
WITH legacy AS (
  SELECT cv.content_id, cv.telegram_user_id, cv.last_viewed_at,
         GREATEST(cv.view_count - COUNT(e.id)::INTEGER, 0) AS missing_events
  FROM content_views cv
  LEFT JOIN content_view_events e
    ON e.content_id = cv.content_id
   AND e.telegram_user_id = cv.telegram_user_id
  GROUP BY cv.content_id, cv.telegram_user_id, cv.view_count, cv.last_viewed_at
)
INSERT INTO content_view_events (content_id, telegram_user_id, viewed_at)
SELECT l.content_id, l.telegram_user_id, l.last_viewed_at
FROM legacy l
CROSS JOIN LATERAL generate_series(1, l.missing_events);

DROP TABLE IF EXISTS content_views;
