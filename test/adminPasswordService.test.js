const test = require('node:test');
const assert = require('node:assert/strict');
const { createAdminPasswordService } = require('../src/services/adminPasswordService');

function createHarness({ initialHash = null, adminPassword = '' } = {}) {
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
  const service = createAdminPasswordService({
    pool,
    config: { adminPassword },
    logger: { warn() {}, log() {} }
  });
  return { service, getHash: () => passwordHash };
}

test('admin password verifies only the matching password', async () => {
  const harness = createHarness();
  await harness.service.update('correct-password');
  assert.equal(await harness.service.verify('correct-password'), true);
  assert.equal(await harness.service.verify('wrong-password'), false);
  assert.ok(harness.getHash().includes(':'));
});

test('initialize stores the configured password only when no hash exists', async () => {
  const harness = createHarness({ adminPassword: 'initial-password' });
  await harness.service.initialize();
  assert.ok(harness.getHash());
  assert.equal(await harness.service.verify('initial-password'), true);
  await harness.service.update('changed-password');
  assert.equal(await harness.service.verify('changed-password'), true);
});

test('does not overwrite an existing password hash during initialization', async () => {
  const harness = createHarness({ adminPassword: 'new-password' });
  await harness.service.update('existing-password');
  const existingHash = harness.getHash();
  await harness.service.initialize();
  assert.equal(harness.getHash(), existingHash);
  assert.equal(await harness.service.verify('existing-password'), true);
});

test('rejects passwords outside the configured length range', async () => {
  const harness = createHarness();
  await assert.rejects(() => harness.service.update('short'), /8–64/);
});
