const test = require('node:test');
const assert = require('node:assert/strict');
const { getReadiness } = require('../src/services/readiness');

test('readiness stays false before application startup', async () => {
  let databaseChecked = false;
  const result = await getReadiness({
    appReady: false,
    checkDatabase: async () => { databaseChecked = true; }
  });

  assert.deepEqual(result, {
    ready: false,
    status: 'not_ready',
    database: 'not_checked'
  });
  assert.equal(databaseChecked, false);
});

test('readiness succeeds when the app and Neon database are ready', async () => {
  const result = await getReadiness({
    appReady: true,
    checkDatabase: async () => true
  });

  assert.deepEqual(result, {
    ready: true,
    status: 'ready',
    database: 'ok'
  });
});

test('readiness fails when Neon database is unavailable', async () => {
  const result = await getReadiness({
    appReady: true,
    checkDatabase: async () => { throw new Error('connection refused'); }
  });

  assert.deepEqual(result, {
    ready: false,
    status: 'not_ready',
    database: 'unavailable'
  });
});
