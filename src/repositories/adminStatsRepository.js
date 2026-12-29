function createAdminStatsRepository(pool) {
  async function getOverview() {
    const result = await pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM users) AS total_users,
        (SELECT COUNT(*)::int FROM users WHERE first_seen_at >= CURRENT_DATE) AS new_users_today,
        (SELECT COUNT(*)::int FROM users WHERE first_seen_at >= NOW() - INTERVAL '7 days') AS new_users_7d,
        (SELECT COUNT(*)::int FROM users WHERE first_seen_at >= NOW() - INTERVAL '30 days') AS new_users_30d,
        (SELECT COUNT(*)::int FROM users WHERE last_seen_at >= NOW() - INTERVAL '1 day') AS active_24h,
        (SELECT COUNT(*)::int FROM users WHERE last_seen_at >= NOW() - INTERVAL '7 days') AS active_7d,
        (SELECT COUNT(*)::int FROM users WHERE last_seen_at >= NOW() - INTERVAL '30 days') AS active_30d,
        (SELECT COUNT(*)::int FROM contents WHERE type='movie' AND status='active') AS movies,
        (SELECT COUNT(*)::int FROM contents WHERE type='series' AND status='active') AS series,
        (SELECT COUNT(*)::int FROM media_variants WHERE status='available') AS available_videos,
        (SELECT COUNT(*)::int FROM media_variants WHERE status IN ('draft','awaiting_video','error')) AS unavailable_videos,
        (SELECT COUNT(*)::int FROM content_view_events) AS video_deliveries,
        (SELECT COUNT(DISTINCT telegram_user_id)::int FROM content_view_events) AS unique_viewers,
        (SELECT COUNT(*)::int FROM search_logs) AS searches,
        (SELECT COUNT(*)::int FROM user_favorites) AS favorites
    `);
    const top = await pool.query(`
      SELECT c.id,c.title,c.code,COUNT(DISTINCT e.telegram_user_id)::int AS viewers,
             COUNT(e.id)::int AS deliveries
      FROM contents c
      JOIN content_view_events e ON e.content_id=c.id
      WHERE c.status='active'
      GROUP BY c.id,c.title,c.code
      ORDER BY deliveries DESC,viewers DESC,c.title
      LIMIT 10
    `);
    const complete = await pool.query(`
      WITH unit_flags AS (
        SELECT u.id,u.content_id,
          BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality))='1080p') AS has_uzbek_1080,
            BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality))='720p') AS has_uzbek_720,
            BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality))='480p') AS has_uzbek_480,
            BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality))='360p') AS has_uzbek_360
        FROM content_units u
        LEFT JOIN media_variants m ON m.content_unit_id=u.id
        WHERE u.unit_type IN ('movie_main','movie_part')
        GROUP BY u.id,u.content_id
      ), movie_flags AS (
        SELECT c.id,BOOL_AND(COALESCE(f.has_uzbek_1080,FALSE) AND COALESCE(f.has_uzbek_720,FALSE)
          AND COALESCE(f.has_uzbek_480,FALSE) AND COALESCE(f.has_uzbek_360,FALSE)) AS complete
        FROM contents c JOIN unit_flags f ON f.content_id=c.id
        WHERE c.type='movie' AND c.status='active'
        GROUP BY c.id
      )
      SELECT COUNT(*)::int AS complete_movies FROM movie_flags WHERE complete
    `);
    return { ...result.rows[0], ...complete.rows[0], top_movies: top.rows };
  }

  async function listUsers({ limit = 10, offset = 0, sort = 'deliveries', search = '' } = {}) {
    const orderBy = sort === 'recent' ? 'u.last_seen_at DESC NULLS LAST' :
      sort === 'newest' ? 'u.first_seen_at DESC NULLS LAST' :
      'COALESCE(v.deliveries,0) DESC,u.last_seen_at DESC NULLS LAST';
    const params = [`%${search.trim()}%`, Number(limit), Number(offset)];
    const [items, total] = await Promise.all([
      pool.query(`
        SELECT u.telegram_user_id,u.first_name,u.username,u.first_seen_at,u.last_seen_at,
               COALESCE(v.deliveries,0)::int AS deliveries,
               COALESCE(v.unique_movies,0)::int AS unique_movies
        FROM users u
        LEFT JOIN (
          SELECT telegram_user_id,COUNT(*) AS deliveries,COUNT(DISTINCT content_id) AS unique_movies
          FROM content_view_events GROUP BY telegram_user_id
        ) v ON v.telegram_user_id=u.telegram_user_id
        WHERE ($1='' OR COALESCE(u.first_name,'') ILIKE $1 OR COALESCE(u.username,'') ILIKE $1
               OR u.telegram_user_id::text ILIKE $1)
        ORDER BY ${orderBy}
        LIMIT $2 OFFSET $3
      `, params),
      pool.query(`
        SELECT COUNT(*)::int AS total FROM users u
        WHERE ($1='' OR COALESCE(u.first_name,'') ILIKE $1 OR COALESCE(u.username,'') ILIKE $1
               OR u.telegram_user_id::text ILIKE $1)
      `, [params[0]])
    ]);
    return { items: items.rows, total: total.rows[0].total };
  }

  async function getUserDetails(telegramUserId) {
    const result = await pool.query(`
      SELECT u.telegram_user_id,u.first_name,u.username,u.first_seen_at,u.last_seen_at,
        (SELECT COUNT(*)::int FROM content_view_events e WHERE e.telegram_user_id=u.telegram_user_id) AS deliveries,
        (SELECT COUNT(DISTINCT e.content_id)::int FROM content_view_events e WHERE e.telegram_user_id=u.telegram_user_id) AS unique_movies,
        (SELECT COUNT(*)::int FROM search_logs s WHERE s.telegram_user_id=u.telegram_user_id) AS searches,
        (SELECT COUNT(*)::int FROM user_favorites f WHERE f.telegram_user_id=u.telegram_user_id) AS favorites,
        (SELECT COUNT(*)::int FROM content_ratings r WHERE r.telegram_user_id=u.telegram_user_id) AS ratings,
        (SELECT COUNT(*)::int FROM referrals r WHERE r.inviter_user_id=u.telegram_user_id) AS invited_friends,
        EXISTS(SELECT 1 FROM subscriptions s WHERE s.telegram_user_id=u.telegram_user_id AND s.expires_at>NOW()) AS paid_active,
        (SELECT s.expires_at FROM subscriptions s WHERE s.telegram_user_id=u.telegram_user_id ORDER BY s.expires_at DESC LIMIT 1) AS paid_until
      FROM users u WHERE u.telegram_user_id=$1
    `, [telegramUserId]);
    return result.rows[0] || null;
  }

  async function getUserActivity(telegramUserId, kind, { limit = 10, offset = 0 } = {}) {
    const queries = {
      watched: `SELECT c.id,c.title,c.code,COUNT(e.id)::int AS deliveries,MAX(e.viewed_at) AS last_seen
        FROM content_view_events e JOIN contents c ON c.id=e.content_id
        WHERE e.telegram_user_id=$1 GROUP BY c.id,c.title,c.code
        ORDER BY MAX(e.viewed_at) DESC LIMIT $2 OFFSET $3`,
      searches: `SELECT searched_value,found,created_at FROM search_logs
        WHERE telegram_user_id=$1 ORDER BY created_at DESC,id DESC LIMIT $2 OFFSET $3`,
      favorites: `SELECT c.id,c.title,c.code,f.created_at FROM user_favorites f
        JOIN contents c ON c.id=f.content_id WHERE f.telegram_user_id=$1
        ORDER BY f.created_at DESC LIMIT $2 OFFSET $3`,
      ratings: `SELECT c.id,c.title,c.code,r.rating,r.updated_at FROM content_ratings r
        JOIN contents c ON c.id=r.content_id WHERE r.telegram_user_id=$1
        ORDER BY r.updated_at DESC LIMIT $2 OFFSET $3`
    };
    const countQueries = {
      watched: 'SELECT COUNT(DISTINCT content_id)::int AS total FROM content_view_events WHERE telegram_user_id=$1',
      searches: 'SELECT COUNT(*)::int AS total FROM search_logs WHERE telegram_user_id=$1',
      favorites: 'SELECT COUNT(*)::int AS total FROM user_favorites WHERE telegram_user_id=$1',
      ratings: 'SELECT COUNT(*)::int AS total FROM content_ratings WHERE telegram_user_id=$1'
    };
    if (!queries[kind]) throw new Error('Unknown user activity kind');
    const [items,total] = await Promise.all([
      pool.query(queries[kind], [telegramUserId, Number(limit), Number(offset)]),
      pool.query(countQueries[kind], [telegramUserId])
    ]);
    return { items: items.rows, total: total.rows[0].total };
  }

  async function listMovies({ limit = 10, offset = 0, type = 'movie', sort = 'deliveries', search = '' } = {}) {
    const orderBy = sort === 'rating' ? 'average_rating DESC NULLS LAST,deliveries DESC' :
      sort === 'newest' ? 'c.id DESC' : 'deliveries DESC,viewers DESC,c.title';
    const [items,total] = await Promise.all([
      pool.query(`
        WITH view_counts AS (
          SELECT content_id,COUNT(DISTINCT telegram_user_id)::int AS viewers,COUNT(*)::int AS deliveries
          FROM content_view_events GROUP BY content_id
        ), rating_counts AS (
          SELECT content_id,
                 CASE WHEN COUNT(DISTINCT telegram_user_id)>=10 THEN ROUND(AVG(rating)::numeric,1) ELSE NULL END AS average_rating,
                 CASE WHEN COUNT(DISTINCT telegram_user_id)>=10 THEN COUNT(DISTINCT telegram_user_id)::int ELSE 0 END AS rating_count
          FROM content_ratings GROUP BY content_id
        )
        SELECT c.id,c.title,c.code,c.type,
          COALESCE(v.viewers,0) AS viewers,COALESCE(v.deliveries,0) AS deliveries,
          r.average_rating,COALESCE(r.rating_count,0) AS rating_count,
          (SELECT COUNT(*)::int FROM media_variants m JOIN content_units u ON u.id=m.content_unit_id
           WHERE u.content_id=c.id AND m.status='available') AS available_variants
        FROM contents c
        LEFT JOIN view_counts v ON v.content_id=c.id
        LEFT JOIN rating_counts r ON r.content_id=c.id
        WHERE c.status='active' AND ($1='all' OR c.type=$1)
          AND ($2='' OR c.title ILIKE $2 OR COALESCE(c.code,'') ILIKE $2)
        ORDER BY ${orderBy}
        LIMIT $3 OFFSET $4
      `, [type,`%${search.trim()}%`,Number(limit),Number(offset)]),
      pool.query(`
        SELECT COUNT(*)::int AS total FROM contents c
        WHERE c.status='active' AND ($1='all' OR c.type=$1)
          AND ($2='' OR c.title ILIKE $2 OR COALESCE(c.code,'') ILIKE $2)
      `, [type,`%${search.trim()}%`])
    ]);
    return { items: items.rows, total: total.rows[0].total };
  }

  async function listCompleteMovies(pageSize = 15, offset = 0) {
    const [items,total] = await Promise.all([
      pool.query(`
        WITH unit_flags AS (
          SELECT u.id,u.content_id,
            BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality))='1080p') AS has_uzbek_1080,
            BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality))='720p') AS has_uzbek_720,
            BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality))='480p') AS has_uzbek_480,
            BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality))='360p') AS has_uzbek_360
          FROM content_units u LEFT JOIN media_variants m ON m.content_unit_id=u.id
          WHERE u.unit_type IN ('movie_main','movie_part')
          GROUP BY u.id,u.content_id
        ), movie_flags AS (
          SELECT c.id,c.title,c.code,
            BOOL_AND(COALESCE(f.has_uzbek_1080,FALSE) AND COALESCE(f.has_uzbek_720,FALSE)
              AND COALESCE(f.has_uzbek_480,FALSE) AND COALESCE(f.has_uzbek_360,FALSE)) AS complete,
            COUNT(f.id)::int AS unit_count
          FROM contents c JOIN unit_flags f ON f.content_id=c.id
          WHERE c.type='movie' AND c.status='active'
          GROUP BY c.id,c.title,c.code
        )
        SELECT c.id,c.title,c.code,c.unit_count,
          (SELECT COUNT(*)::int FROM media_variants m JOIN content_units u ON u.id=m.content_unit_id
           WHERE u.content_id=c.id AND m.status='available') AS video_count
        FROM movie_flags c WHERE c.complete=TRUE ORDER BY c.title LIMIT $1 OFFSET $2
      `,[pageSize,offset]),
      pool.query(`
        WITH unit_flags AS (
          SELECT u.id,u.content_id,
            BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality))='1080p') AS has_uzbek_1080,
            BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality))='720p') AS has_uzbek_720,
            BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality))='480p') AS has_uzbek_480,
            BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality))='360p') AS has_uzbek_360
          FROM content_units u LEFT JOIN media_variants m ON m.content_unit_id=u.id
          WHERE u.unit_type IN ('movie_main','movie_part') GROUP BY u.id,u.content_id
        ), movie_flags AS (
          SELECT c.id,BOOL_AND(COALESCE(f.has_uzbek_1080,FALSE) AND COALESCE(f.has_uzbek_720,FALSE)
              AND COALESCE(f.has_uzbek_480,FALSE) AND COALESCE(f.has_uzbek_360,FALSE)) AS complete
          FROM contents c JOIN unit_flags f ON f.content_id=c.id
          WHERE c.type='movie' AND c.status='active' GROUP BY c.id
        ) SELECT COUNT(*)::int AS total FROM movie_flags WHERE complete=TRUE
      `)
    ]);
    return { items: items.rows, total: total.rows[0].total };
  }

  async function getActivity() {
    const [summary, dailyViews, dailyUsers, dailySearches] = await Promise.all([
      pool.query(`
        SELECT
          (SELECT COUNT(DISTINCT telegram_user_id)::int FROM content_view_events WHERE viewed_at>=NOW()-INTERVAL '1 day') AS viewers_24h,
          (SELECT COUNT(DISTINCT telegram_user_id)::int FROM content_view_events WHERE viewed_at>=NOW()-INTERVAL '7 days') AS viewers_7d,
          (SELECT COUNT(DISTINCT telegram_user_id)::int FROM content_view_events WHERE viewed_at>=NOW()-INTERVAL '30 days') AS viewers_30d,
          (SELECT COUNT(*)::int FROM content_view_events WHERE viewed_at>=NOW()-INTERVAL '1 day') AS deliveries_24h,
          (SELECT COUNT(*)::int FROM search_logs WHERE created_at>=NOW()-INTERVAL '1 day') AS searches_24h,
          (SELECT COUNT(*)::int FROM search_logs WHERE created_at>=NOW()-INTERVAL '7 days') AS searches_7d
      `),
      pool.query(`SELECT DATE(viewed_at) AS day,COUNT(*)::int AS deliveries,COUNT(DISTINCT telegram_user_id)::int AS viewers
        FROM content_view_events WHERE viewed_at>=CURRENT_DATE-INTERVAL '6 days'
        GROUP BY DATE(viewed_at) ORDER BY day`),
      pool.query(`SELECT DATE(first_seen_at) AS day,COUNT(*)::int AS new_users
        FROM users WHERE first_seen_at>=CURRENT_DATE-INTERVAL '6 days'
        GROUP BY DATE(first_seen_at) ORDER BY day`),
      pool.query(`SELECT DATE(created_at) AS day,COUNT(*)::int AS searches
        FROM search_logs WHERE created_at>=CURRENT_DATE-INTERVAL '6 days'
        GROUP BY DATE(created_at) ORDER BY day`)
    ]);
    return { summary: summary.rows[0], dailyViews: dailyViews.rows, dailyUsers: dailyUsers.rows, dailySearches: dailySearches.rows };
  }


  async function getSearchSummary() {
    const result = await pool.query(`
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE created_at >= date_trunc('day', NOW() AT TIME ZONE 'Asia/Tashkent') AT TIME ZONE 'Asia/Tashkent')::int AS today,
        COUNT(*) FILTER (WHERE created_at >= date_trunc('week', NOW() AT TIME ZONE 'Asia/Tashkent') AT TIME ZONE 'Asia/Tashkent')::int AS week,
        COUNT(*) FILTER (WHERE created_at >= date_trunc('month', NOW() AT TIME ZONE 'Asia/Tashkent') AT TIME ZONE 'Asia/Tashkent')::int AS month,
        COUNT(*) FILTER (WHERE found=TRUE)::int AS found,
        COUNT(*) FILTER (WHERE found=FALSE)::int AS not_found
      FROM search_logs
    `);
    return result.rows[0];
  }

  async function getSearchHistory(period = 'all', { limit = 15, offset = 0 } = {}) {
    const allowedPeriods = ['today', 'week', 'month', 'all'];
    if (!allowedPeriods.includes(period)) throw new Error('Unknown search period');
    const where = `
      ($1='all'
        OR ($1='today' AND created_at >= date_trunc('day', NOW() AT TIME ZONE 'Asia/Tashkent') AT TIME ZONE 'Asia/Tashkent')
        OR ($1='week' AND created_at >= date_trunc('week', NOW() AT TIME ZONE 'Asia/Tashkent') AT TIME ZONE 'Asia/Tashkent')
        OR ($1='month' AND created_at >= date_trunc('month', NOW() AT TIME ZONE 'Asia/Tashkent') AT TIME ZONE 'Asia/Tashkent'))
    `;
    const [items, total] = await Promise.all([
      pool.query(`SELECT id,telegram_user_id,searched_value,found,created_at
        FROM search_logs WHERE ${where}
        ORDER BY created_at DESC,id DESC LIMIT $2 OFFSET $3`, [period, Number(limit), Number(offset)]),
      pool.query(`SELECT COUNT(*)::int AS total FROM search_logs WHERE ${where}`, [period])
    ]);
    return { items: items.rows, total: total.rows[0].total };
  }

  return { getOverview, listUsers, getUserDetails, getUserActivity, listMovies, listCompleteMovies, getActivity, getSearchSummary, getSearchHistory };
}

module.exports = { createAdminStatsRepository };
