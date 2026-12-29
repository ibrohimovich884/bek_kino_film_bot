function createContentRepository(pool) {
  async function findByCode(code, { activeOnly = true } = {}) {
    const result = await pool.query(
      `SELECT c.*,COALESCE(array_agg(DISTINCT cat.name) FILTER (WHERE cat.name IS NOT NULL),'{}') categories,COALESCE((SELECT json_agg(json_build_object('full_name',p.full_name,'role',cp.role,'character_name',cp.character_name) ORDER BY cp.role,cp.credit_order,p.full_name) FROM content_people cp JOIN people p ON p.id=cp.person_id WHERE cp.content_id=c.id),'[]'::json) AS people,
              COALESCE((SELECT json_agg(json_build_object('award_name',a.award_name,'award_organization',a.award_organization,'award_category',a.award_category,'award_year',a.award_year,'result',a.result) ORDER BY a.award_year DESC NULLS LAST,a.award_name) FROM content_awards a WHERE a.content_id=c.id),'[]'::json) AS awards,
              COALESCE((SELECT json_agg(json_build_object('url',t.url,'language',t.language,'is_official',t.is_official) ORDER BY t.is_official DESC,t.id) FROM content_trailers t WHERE t.content_id=c.id),'[]'::json) AS trailers
       FROM contents c
       LEFT JOIN content_categories cc ON cc.content_id=c.id
       LEFT JOIN categories cat ON cat.id=cc.category_id
       WHERE c.code=$1 ${activeOnly ? "AND c.status='active'" : ''}
       GROUP BY c.id`,
      [code]
    );
    return result.rows[0] || null;
  }

  async function findPublishableById(contentId) {
    const result = await pool.query(
      `SELECT c.*,COALESCE(array_agg(DISTINCT cat.name) FILTER (WHERE cat.name IS NOT NULL),'{}') categories,
              COALESCE((SELECT json_agg(json_build_object('full_name',p.full_name,'role',cp.role,'character_name',cp.character_name) ORDER BY cp.role,cp.credit_order,p.full_name) FROM content_people cp JOIN people p ON p.id=cp.person_id WHERE cp.content_id=c.id),'[]'::json) AS people,
              COALESCE((SELECT json_agg(json_build_object('award_name',a.award_name,'award_organization',a.award_organization,'award_category',a.award_category,'award_year',a.award_year,'result',a.result) ORDER BY a.award_year DESC NULLS LAST,a.award_name) FROM content_awards a WHERE a.content_id=c.id),'[]'::json) AS awards,
              COALESCE((SELECT json_agg(json_build_object('url',t.url,'language',t.language,'is_official',t.is_official) ORDER BY t.is_official DESC,t.id) FROM content_trailers t WHERE t.content_id=c.id),'[]'::json) AS trailers
       FROM contents c
       LEFT JOIN content_categories cc ON cc.content_id=c.id
       LEFT JOIN categories cat ON cat.id=cc.category_id
       WHERE c.id=$1
       GROUP BY c.id`,
      [contentId]
    );
    return result.rows[0] || null;
  }

  async function findActiveByCode(code) {
    const result = await pool.query(
      "SELECT id,title,code FROM contents WHERE code=$1 AND status='active'",
      [code]
    );
    return result.rows;
  }

  async function findCodeById(contentId) {
    const result = await pool.query('SELECT code FROM contents WHERE id=$1', [contentId]);
    return result.rows[0] || null;
  }

  async function findActiveUnit(unitId) {
    const result = await pool.query(
      "SELECT u.content_id FROM content_units u JOIN contents c ON c.id=u.content_id WHERE u.id=$1 AND c.status='active'",
      [unitId]
    );
    return result.rows[0] || null;
  }

  async function listActiveByCategory(categoryId, { limit = 30, offset = 0 } = {}) {
    const result = await pool.query(
      `SELECT c.id,c.title,c.code
       FROM contents c
       JOIN content_categories cc ON cc.content_id=c.id
       WHERE cc.category_id=$1 AND c.status='active'
         AND EXISTS (
           SELECT 1 FROM media_variants m
           JOIN content_units u ON u.id=m.content_unit_id
           WHERE u.content_id=c.id AND m.status='available'
         )
       ORDER BY c.title,c.id
       LIMIT $2 OFFSET $3`,
      [categoryId, limit, offset]
    );
    return result.rows;
  }

  async function listNewestAvailable() {
    const result = await pool.query(
      `SELECT c.id,c.title,c.code
       FROM contents c
       WHERE c.status='active'
         AND EXISTS (
           SELECT 1 FROM media_variants m
           JOIN content_units u ON u.id=m.content_unit_id
           WHERE u.content_id=c.id AND m.status='available'
         )
       ORDER BY c.created_at DESC
       LIMIT 10`
    );
    return result.rows;
  }

  async function listCategoriesWithAvailableContent() {
    const result = await pool.query(
      `SELECT cat.id,cat.name
       FROM categories cat
       JOIN content_categories cc ON cc.category_id=cat.id
       JOIN contents c ON c.id=cc.content_id
       WHERE c.status='active'
         AND EXISTS (
           SELECT 1 FROM media_variants m
           JOIN content_units u ON u.id=m.content_unit_id
           WHERE u.content_id=c.id AND m.status='available'
         )
       GROUP BY cat.id,cat.name
       ORDER BY cat.name`
    );
    return result.rows;
  }

  async function listPopularAvailable() {
    const result = await pool.query(
      `SELECT c.id,c.title,c.code,COUNT(v.id)::int AS views
       FROM contents c
       LEFT JOIN content_view_events v ON v.content_id=c.id
       WHERE c.status='active'
         AND EXISTS (
           SELECT 1 FROM media_variants m
           JOIN content_units u ON u.id=m.content_unit_id
           WHERE u.content_id=c.id AND m.status='available'
         )
       GROUP BY c.id
       ORDER BY views DESC,c.created_at DESC
       LIMIT 10`
    );
    return result.rows;
  }

  async function listTopRatedAvailable() {
    const result = await pool.query(
      `SELECT c.id,c.title,c.code,ROUND(AVG(cr.rating)::numeric,1) AS score,COUNT(cr.rating)::int AS votes
       FROM contents c
       JOIN content_ratings cr ON cr.content_id=c.id
       WHERE c.status='active'
         AND EXISTS (
           SELECT 1 FROM media_variants m
           JOIN content_units u ON u.id=m.content_unit_id
           WHERE u.content_id=c.id AND m.status='available'
         )
       GROUP BY c.id
       HAVING COUNT(DISTINCT cr.telegram_user_id)>=10
       ORDER BY (SUM(cr.rating)+5*(SELECT AVG(rating) FROM content_ratings))/(COUNT(DISTINCT cr.telegram_user_id)+5) DESC,
         COUNT(cr.rating) DESC
       LIMIT 10`
    );
    return result.rows;
  }

  async function archiveActiveById(contentId) {
    const result = await pool.query(
      "UPDATE contents SET status='archived',updated_at=NOW() WHERE id=$1 AND status='active' RETURNING id,title,code,public_chat_id,public_message_id",
      [contentId]
    );
    return result.rows[0] || null;
  }

  async function markPosterInvalid(contentId) {
    await pool.query(
      "UPDATE contents SET poster_file_id=NULL,status='draft',updated_at=NOW() WHERE id=$1",
      [contentId]
    );
  }

  async function updatePublicMessage(contentId, chatId, messageId) {
    await pool.query(
      'UPDATE contents SET public_chat_id=$1,public_message_id=$2 WHERE id=$3',
      [chatId, messageId, contentId]
    );
  }

  return {
    findByCode, findPublishableById, findActiveByCode, findCodeById, findActiveUnit,
    listActiveByCategory, listNewestAvailable, listCategoriesWithAvailableContent,
    listPopularAvailable, listTopRatedAvailable, archiveActiveById, markPosterInvalid, updatePublicMessage
  };
}

module.exports = { createContentRepository };
