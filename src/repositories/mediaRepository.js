function createMediaRepository(pool) {
  async function hasAvailableForContent(contentId) {
    const result = await pool.query(
      "SELECT EXISTS(SELECT 1 FROM media_variants m JOIN content_units u ON u.id=m.content_unit_id WHERE u.content_id=$1 AND m.status='available') AS ready",
      [contentId]
    );
    return Boolean(result.rows[0]?.ready);
  }

  async function listUnitsWithAvailableVariants(contentId) {
    const result = await pool.query(
      `SELECT u.*,COUNT(v.id) FILTER (WHERE v.status='available')::int AS available_count
       FROM content_units u
       LEFT JOIN media_variants v ON v.content_unit_id=u.id
       WHERE u.content_id=$1
       GROUP BY u.id
       ORDER BY u.sort_order,u.id`,
      [contentId]
    );
    return result.rows;
  }

  async function listAvailableByUnit(unitId) {
    const result = await pool.query(
      "SELECT id,language,quality,file_size_mb FROM media_variants WHERE content_unit_id=$1 AND status='available' ORDER BY language,quality",
      [unitId]
    );
    return result.rows;
  }

  async function listAvailableFormatsByContent(contentId) {
    const result = await pool.query(
      `SELECT DISTINCT language,quality
       FROM media_variants m
       JOIN content_units u ON u.id=m.content_unit_id
       WHERE u.content_id=$1 AND m.status='available'
       ORDER BY language,quality`,
      [contentId]
    );
    return result.rows;
  }

  async function findAvailableForDelivery(variantId) {
    const result = await pool.query(
      `SELECT m.source_chat_id,m.source_message_id,c.id AS content_id,c.title,c.code
       FROM media_variants m
       JOIN content_units u ON u.id=m.content_unit_id
       JOIN contents c ON c.id=u.content_id
       WHERE m.id=$1 AND m.status='available' AND c.status='active'`,
      [variantId]
    );
    return result.rows[0] || null;
  }

  return {
    hasAvailableForContent, listUnitsWithAvailableVariants,
    listAvailableByUnit, listAvailableFormatsByContent, findAvailableForDelivery
  };
}

module.exports = { createMediaRepository };
