function createAdminSessionRepository(pool) {
  async function getByTelegramUserId(telegramUserId) {
    const result = await pool.query(
      'SELECT step,data FROM admin_sessions WHERE telegram_user_id=$1',
      [telegramUserId]
    );
    return result.rows[0] || null;
  }

  async function start(telegramUserId, step) {
    await pool.query(
      "INSERT INTO admin_sessions (telegram_user_id,step,data) VALUES ($1,$2,'{}') ON CONFLICT (telegram_user_id) DO UPDATE SET step=EXCLUDED.step,data='{}',updated_at=NOW()",
      [telegramUserId, step]
    );
  }

  async function deleteByTelegramUserId(telegramUserId) {
    await pool.query('DELETE FROM admin_sessions WHERE telegram_user_id=$1', [telegramUserId]);
  }

  async function clearPendingExceptConfirm(telegramUserId) {
    await pool.query(
      "DELETE FROM admin_sessions WHERE telegram_user_id=$1 AND step<>'confirm'",
      [telegramUserId]
    );
  }

  async function updateStepAndData(telegramUserId, step, data) {
    await pool.query(
      "UPDATE admin_sessions SET step=$2,data=$3,updated_at=NOW() WHERE telegram_user_id=$1",
      [telegramUserId, step, JSON.stringify(data)]
    );
  }

  return {
    getByTelegramUserId,
    start,
    deleteByTelegramUserId,
    clearPendingExceptConfirm,
    updateStepAndData
  };
}

module.exports = { createAdminSessionRepository };
