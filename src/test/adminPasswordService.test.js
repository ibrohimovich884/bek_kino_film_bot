const test = require('node:test');
const assert = require('node:assert/strict');
const { createAdminPasswordService } = require('../services/adminPasswordService');

function createHarness(initialHash = null) {
  let passwordHash = initialHash;
  const pool = {
    async query(sql, values = []) {
      if (sql.startsWith('SELECT setting_value')) {
        return { rows: passwordHash ? [{ setting_value: passwordHash }] : [], rowCount: passwordHash ? 1 : 0 };
      }
      if (sql.startsWith('INSERT') && sql.includes('DO NOTHING')) {
        if (!passwordHash) passwordHash = values[0];
        return { rows: [], rowCount: 1 };
      }
      if (sql.startsWith('INSERT') && sql.includes('DO UPDATE')) {
        passwordHash = values[0];
        return { rows: [], rowCount: 1 };
      }
      throw new Error('Unexpected SQL: ' + sql);
    }
  };
  const logger = { warn() {}, log() {} };
  const service = createAdminPasswordService({ pool, config: { adminPassword: '' }, logger });
  return { service, getHash: () => passwordHash };
}

test('admin password hash verifies only the matching password', async () => {
  const harness = createHarness();
  const hash = await harness.service.hash('correct-password');
  await harness.service.update('correct-password');
  assert.equal(await harness.service.verify('correct-password'), true);
  assert.equal(await harness.service.verify('wrong-password'), false);
  assert.ok(hash.includes(':'));
});

test('initialize stores the configured password only when no hash exists', async () => {
  const harness = createHarness();
  const service = createAdminPasswordService({
    pool: {
      async query(sql, values = []) {
        if (sql.startsWith('SELECT setting_value')) return { rows: [], rowCount: 0 };
        if (sql.includes('DO NOTHING')) { harness.saved = values[0]; return { rows: [], rowCount: 1 }; }
        throw new Error('Unexpected SQL');
      }
    },
    config: { adminPassword: 'initial-password' },
    logger: { warn() {}, log() {} }
  });
  await service.initialize();
  assert.ok(harness.saved);
  assert.equal(await service.verify('initial-password'), false);
});

test('rejects passwords outside the configured length range', async () => {
  const harness = createHarness();
  await assert.rejects(() => harness.service.update('short'), /8–64/);
});
