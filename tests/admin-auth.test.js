const test = require('node:test');
const assert = require('node:assert/strict');
const { createAdminAuthService } = require('../src/services/adminAuthService');

test('admin passwords are salted and verified without storing plaintext', async () => {
  let storedHash = null;
  const pool = {
    async query(sql, params = []) {
      if (sql.includes('SELECT setting_value')) {
        return storedHash
          ? { rowCount: 1, rows: [{ setting_value: storedHash }] }
          : { rowCount: 0, rows: [] };
      }
      if (sql.includes('INSERT INTO bot_settings')) {
        storedHash = params[0];
        return { rowCount: 1, rows: [] };
      }
      throw new Error('Unexpected SQL in test: ' + sql);
    }
  };
  const auth = createAdminAuthService({ pool, config: { adminPassword: 'TestPass123' } });
  const hash = await auth.hashAdminPassword('TestPass123');

  assert.notEqual(hash, 'TestPass123');
  assert.match(hash, /^[a-f0-9]{32}:[a-f0-9]{128}$/);
  storedHash = hash;

  assert.equal(await auth.verifyAdminPassword('TestPass123'), true);
  assert.equal(await auth.verifyAdminPassword('WrongPass123'), false);
});
