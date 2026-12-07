function createAdminSessionRepository(pool) {
  async function getByTelegramUserId(telegramUserId) {
    const result = await pool.query(
      'SELECT step,data FROM admin_sessions WHERE telegram_user_id=$1',
      [telegramUserId]
    );
    return result.rows[0] || null;
  }

  async function deleteByTelegramUserId(telegramUserId) {
    await pool.query('DELETE FROM admin_sessions WHERE telegram_user_id=$1', [telegramUserId]);
  }

  return { getByTelegramUserId, deleteByTelegramUserId };
}

module.exports = { createAdminSessionRepository };
