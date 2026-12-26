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

  async function setCatalogFrozen(contentId, frozen) {
    await pool.query('UPDATE contents SET catalog_frozen=$2 WHERE id=$1', [contentId, frozen]);
  }

  return { findActiveByCode, archiveActiveById, setCatalogFrozen };
}

module.exports = { createAdminCatalogRepository };
