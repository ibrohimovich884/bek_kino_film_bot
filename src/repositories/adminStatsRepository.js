function createAdminStatsRepository(pool) {
  async function getOverview() {
    return Promise.all([
      pool.query("SELECT COUNT(*)::int n FROM media_variants WHERE status='available'"),
      pool.query("SELECT COUNT(*)::int n FROM contents WHERE type='movie'"),
      pool.query("SELECT COUNT(*)::int n FROM contents WHERE type='series'"),
      pool.query("SELECT COUNT(*)::int n FROM media_variants WHERE status IN ('draft','awaiting_video','error')"),
      pool.query('SELECT COUNT(*)::int n FROM users'),
      pool.query("SELECT COUNT(*)::int n,COALESCE(SUM(start_count),0)::int total FROM users WHERE started_at IS NOT NULL"),
      pool.query('SELECT COUNT(DISTINCT telegram_user_id)::int n,COALESCE(SUM(view_count),0)::int total FROM content_views'),
      pool.query("SELECT c.title,c.code,COUNT(DISTINCT v.telegram_user_id)::int AS viewers, COALESCE(SUM(v.view_count),0)::int AS plays FROM contents c JOIN content_views v ON v.content_id=c.id WHERE c.status='active' GROUP BY c.id ORDER BY viewers DESC,plays DESC LIMIT 10"),
      pool.query('SELECT COUNT(*)::int n FROM user_favorites'),
      pool.query(`WITH unit_flags AS (
        SELECT u.id,u.content_id,
          BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality))='720p') AS has_uzbek_720,
          BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek') AS has_uzbek,
          BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language)) IN ('english','ingliz','inglizcha')) AS has_english,
          BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language)) IN ('russian','rus','ruscha')) AS has_russian,
          BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality)) IN ('480p','360p')) AS has_lower
        FROM content_units u LEFT JOIN media_variants m ON m.content_unit_id=u.id
        WHERE u.unit_type IN ('movie_main','movie_part')
        GROUP BY u.id,u.content_id
      ), movie_flags AS (
        SELECT c.id,
          BOOL_AND(COALESCE(f.has_uzbek_720,FALSE)
            AND COALESCE(f.has_uzbek,FALSE)
            AND COALESCE(f.has_english,FALSE)
            AND COALESCE(f.has_russian,FALSE)
            AND COALESCE(f.has_lower,FALSE)) AS complete
        FROM contents c JOIN unit_flags f ON f.content_id=c.id
        WHERE c.status='active' AND c.type='movie'
        GROUP BY c.id
      )
      SELECT COUNT(*)::int n FROM movie_flags WHERE complete=TRUE`)
    ]);
  }

  async function listCompleteMovies(pageSize, offset) {
    const cte = `WITH unit_flags AS (
      SELECT u.id,u.content_id,
        BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality))='720p') AS has_uzbek_720,
        BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek') AS has_uzbek,
        BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language)) IN ('english','ingliz','inglizcha')) AS has_english,
        BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language)) IN ('russian','rus','ruscha')) AS has_russian,
        BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality)) IN ('480p','360p')) AS has_lower
      FROM content_units u LEFT JOIN media_variants m ON m.content_unit_id=u.id
      WHERE u.unit_type IN ('movie_main','movie_part')
      GROUP BY u.id,u.content_id
    ), movie_flags AS (
      SELECT c.id,c.title,c.code,
        BOOL_AND(COALESCE(f.has_uzbek_720,FALSE)
          AND COALESCE(f.has_uzbek,FALSE)
          AND COALESCE(f.has_english,FALSE)
          AND COALESCE(f.has_russian,FALSE)
          AND COALESCE(f.has_lower,FALSE)) AS complete,
        COUNT(f.id)::int AS unit_count
      FROM contents c JOIN unit_flags f ON f.content_id=c.id
      WHERE c.status='active' AND c.type='movie'
      GROUP BY c.id,c.title,c.code
    )`;
    const [items,total] = await Promise.all([
      pool.query(cte+` SELECT c.id,c.title,c.code,c.unit_count,
        (SELECT COUNT(*)::int FROM media_variants m JOIN content_units u ON u.id=m.content_unit_id WHERE u.content_id=c.id AND m.status='available') AS video_count
        FROM movie_flags c WHERE c.complete=TRUE ORDER BY c.title LIMIT $1 OFFSET $2`,[pageSize,offset]),
      pool.query(cte+' SELECT COUNT(*)::int AS total FROM movie_flags WHERE complete=TRUE')
    ]);
    return { items: items.rows, total: Number(total.rows[0]?.total || 0) };
  }

  return { getOverview, listCompleteMovies };
}

module.exports = { createAdminStatsRepository };
