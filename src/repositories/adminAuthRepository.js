function createAdminAuthRepository(pool) {
  async function getPasswordHash() {
    const result = await pool.query(
      "SELECT setting_value FROM bot_settings WHERE setting_key='admin_password_hash'"
    );
    return result.rows[0]?.setting_value || null;
  }

  async function hasPassword() {
    const result = await pool.query(
      "SELECT 1 FROM bot_settings WHERE setting_key='admin_password_hash'"
    );
    return result.rowCount > 0;
  }

  async function insertInitialPasswordHash(passwordHash) {
    await pool.query(
      "INSERT INTO bot_settings (setting_key,setting_value) VALUES ('admin_password_hash',$1) ON CONFLICT (setting_key) DO NOTHING",
      [passwordHash]
    );
  }

  async function savePasswordHash(passwordHash) {
    await pool.query(
      "INSERT INTO bot_settings (setting_key,setting_value) VALUES ('admin_password_hash',$1) ON CONFLICT (setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=NOW()",
      [passwordHash]
    );
  }

  async function getActiveLockSeconds(telegramUserId) {
    const result = await pool.query(
      'SELECT GREATEST(1,CEIL(EXTRACT(EPOCH FROM (locked_until-NOW())))::int) AS seconds FROM admin_login_attempts WHERE telegram_user_id=$1 AND locked_until>NOW()',
      [telegramUserId]
    );
    return result.rows[0]?.seconds ?? null;
  }

  async function recordFailedLogin(telegramUserId) {
    const result = await pool.query(
      `INSERT INTO admin_login_attempts (telegram_user_id,failed_attempts,updated_at)
       VALUES ($1,1,NOW())
       ON CONFLICT (telegram_user_id) DO UPDATE SET
         failed_attempts=CASE WHEN admin_login_attempts.locked_until IS NOT NULL AND admin_login_attempts.locked_until<=NOW()
           THEN 1 ELSE admin_login_attempts.failed_attempts+1 END,
         locked_until=CASE WHEN
           (CASE WHEN admin_login_attempts.locked_until IS NOT NULL AND admin_login_attempts.locked_until<=NOW()
             THEN 1 ELSE admin_login_attempts.failed_attempts+1 END)>=5
           THEN NOW()+INTERVAL '15 minutes' ELSE NULL END,
         updated_at=NOW()
       RETURNING failed_attempts,locked_until`,
      [telegramUserId]
    );
    return result.rows[0];
  }

  async function clearFailedLogins(telegramUserId) {
    await pool.query('DELETE FROM admin_login_attempts WHERE telegram_user_id=$1', [telegramUserId]);
  }

  async function deleteAdminSession(telegramUserId) {
    await pool.query('DELETE FROM admin_sessions WHERE telegram_user_id=$1', [telegramUserId]);
  }

  return {
    getPasswordHash, hasPassword, insertInitialPasswordHash, savePasswordHash,
    getActiveLockSeconds, recordFailedLogin, clearFailedLogins, deleteAdminSession
  };
}

module.exports = { createAdminAuthRepository };
