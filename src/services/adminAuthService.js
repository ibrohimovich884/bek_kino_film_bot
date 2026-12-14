const crypto = require('node:crypto');

function createAdminAuthService({ pool, config }) {
  function hashAdminPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    return new Promise((resolve, reject) => {
      crypto.scrypt(password, salt, 64, (error, derivedKey) => {
        if (error) return reject(error);
        resolve(salt + ':' + derivedKey.toString('hex'));
      });
    });
  }
  async function verifyAdminPassword(password) {
    const result = await pool.query(
      "SELECT setting_value FROM bot_settings WHERE setting_key='admin_password_hash'"
    );
    if (!result.rowCount) return false;
    const [salt, stored] = result.rows[0].setting_value.split(':');
    if (!salt || !stored) return false;
    return new Promise((resolve, reject) => {
      crypto.scrypt(password, salt, 64, (error, derivedKey) => {
        if (error) return reject(error);
        const actual = Buffer.from(derivedKey.toString('hex'), 'hex');
        const expected = Buffer.from(stored, 'hex');
        resolve(actual.length === expected.length && crypto.timingSafeEqual(actual, expected));
      });
    });
  }
  async function initializeAdminPassword() {
    const existing = await pool.query(
      "SELECT 1 FROM bot_settings WHERE setting_key='admin_password_hash'"
    );
    if (existing.rowCount) return;
  
    if (!config.adminPassword) {
      console.warn('Admin password is not initialized. Set ADMIN_PASSWORD (8–64 characters) in the hosting environment.');
      return;
    }
    if (config.adminPassword.length < 8 || config.adminPassword.length > 64) {
      throw new Error('ADMIN_PASSWORD must be 8–64 characters long.');
    }
    const passwordHash = await hashAdminPassword(config.adminPassword);
    await pool.query(
      "INSERT INTO bot_settings (setting_key,setting_value) VALUES ('admin_password_hash',$1) ON CONFLICT (setting_key) DO NOTHING",
      [passwordHash]
    );
    console.log('Initial admin password securely initialized in database.');
  }
  return { hashAdminPassword, verifyAdminPassword, initializeAdminPassword };
}

module.exports = { createAdminAuthService };
