const test = require('node:test');
const assert = require('node:assert/strict');
const { createPremiumRepository } = require('../src/repositories/premiumRepository');

test('Premium access includes paid and active referral entitlements without mixing their records', async () => {
  let query;
  const pool = {
    async query(sql, params) {
      query = { sql, params };
      return { rows: [{ expires_at: new Date('2027-01-10T00:00:00Z') }] };
    }
  };
  const repository = createPremiumRepository(pool);
  const until = await repository.getActiveUntil(12345);
  assert.equal(until.toISOString(), '2027-01-10T00:00:00.000Z');
  assert.match(query.sql, /FROM subscriptions/);
  assert.match(query.sql, /FROM referrals/);
  assert.match(query.sql, /status='active'/);
  assert.deepEqual(query.params, [12345]);
});

test('expired or suspended referral rewards are excluded from Premium access', async () => {
  let query;
  const pool = {
    async query(sql) {
      query = sql;
      return { rows: [{ expires_at: null }] };
    }
  };
  const repository = createPremiumRepository(pool);
  assert.equal(await repository.getActiveUntil(12345), null);
  assert.match(query, /expires_at>NOW\(\)/);
  assert.match(query, /status='active'/);
});
