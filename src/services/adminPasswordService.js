const crypto = require('node:crypto');
const { createAdminSettingsRepository } = require('../repositories/adminSettingsRepository');

function deriveKey(password, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (error, key) => {
      if (error) return reject(error);
      resolve(key);
    });
  });
}

function createAdminPasswordService({ pool, config, logger = console }) {
  const settings = createAdminSettingsRepository(pool);

  async function hash(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const key = await deriveKey(password, salt);
    return salt + ':' + key.toString('hex');
  }

  async function verify(password) {
    const storedHash = await settings.getPasswordHash();
    if (!storedHash) return false;

    const [salt, storedKey] = storedHash.split(':');
    if (!salt || !/^[a-f0-9]{128}$/i.test(storedKey || '')) return false;

    const actualKey = await deriveKey(password, salt);
    const expectedKey = Buffer.from(storedKey, 'hex');
    return actualKey.length === expectedKey.length
      && crypto.timingSafeEqual(actualKey, expectedKey);
  }

  async function initialize() {
    if (await settings.getPasswordHash()) return;

    if (!config.adminPassword) {
      logger.warn('Admin password is not initialized. Set ADMIN_PASSWORD (8–64 characters) in the hosting environment.');
      return;
    }
    if (config.adminPassword.length < 8 || config.adminPassword.length > 64) {
      throw new Error('ADMIN_PASSWORD must be 8–64 characters long.');
    }

    await settings.createPasswordHashIfMissing(await hash(config.adminPassword));
    logger.log('Initial admin password securely initialized in database.');
  }

  async function update(password) {
    if (password.length < 8 || password.length > 64) {
      throw new Error('Admin password must be 8–64 characters long.');
    }
    await settings.updatePasswordHash(await hash(password));
  }

  return { hash, verify, initialize, update };
}

module.exports = { createAdminPasswordService };
