function createAdminCatalogRepository(pool) {
  async function findActiveByCode(code) {
    const result = await pool.query(
      "SELECT id,title,code,type FROM contents WHERE code=$1 AND status='active'",
      [code]
    );
    return result.rows[0] || null;
  }

  async function archiveActiveById(contentId) {
    const result = await pool.query(
      "UPDATE contents SET status='archived',updated_at=NOW() WHERE id=$1 AND status='active' RETURNING id,title,code,public_chat_id,public_message_id",
      [contentId]
    );
    return result.rows[0] || null;
  }

  return { findActiveByCode, archiveActiveById };
}

module.exports = { createAdminCatalogRepository };
