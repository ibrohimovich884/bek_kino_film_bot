function createAdminSettingsRepository(pool) {
  async function getPasswordHash() {
    const result = await pool.query(
      "SELECT setting_value FROM bot_settings WHERE setting_key='admin_password_hash'"
    );
    return result.rows[0]?.setting_value || null;
  }

  async function createPasswordHashIfMissing(passwordHash) {
    await pool.query(
      "INSERT INTO bot_settings (setting_key,setting_value) VALUES ('admin_password_hash',$1) ON CONFLICT (setting_key) DO NOTHING",
      [passwordHash]
    );
  }

  async function updatePasswordHash(passwordHash) {
    await pool.query(
      "INSERT INTO bot_settings (setting_key,setting_value) VALUES ('admin_password_hash',$1) ON CONFLICT (setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=NOW()",
      [passwordHash]
    );
  }

  return { getPasswordHash, createPasswordHashIfMissing, updatePasswordHash };
}

module.exports = { createAdminSettingsRepository };
