const test = require('node:test');
const assert = require('node:assert/strict');
const { createPremiumRepository } = require('../src/repositories/premiumRepository');

function setup({
  paymentInserted = true,
  existingPayment = null,
  previousExpiry = null,
  currentExpiry = new Date('2027-02-01T00:00:00.000Z'),
  failEvent = false
} = {}) {
  const calls = [];
  const client = {
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [], rowCount: 0 };
      if (sql.includes('pg_advisory_xact_lock')) return { rows: [], rowCount: 1 };
      if (sql.includes('INSERT INTO payments')) return { rows: [], rowCount: paymentInserted ? 1 : 0 };
      if (sql.includes('SELECT telegram_user_id,plan,stars,days,refunded_at FROM payments')) {
        return { rows: existingPayment ? [existingPayment] : [], rowCount: existingPayment ? 1 : 0 };
      }
      if (sql.includes('SELECT expires_at FROM subscriptions') && sql.includes('FOR UPDATE')) {
        return { rows: previousExpiry ? [{ expires_at: previousExpiry }] : [], rowCount: previousExpiry ? 1 : 0 };
      }
      if (sql.includes('INSERT INTO subscriptions')) return { rows: [{ expires_at: currentExpiry }], rowCount: 1 };
      if (sql.includes('INSERT INTO user_subscription_events')) {
        if (failEvent) throw new Error('event insert failed');
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('SELECT expires_at FROM subscriptions')) {
        return { rows: [{ expires_at: currentExpiry }], rowCount: 1 };
      }
      throw new Error('Unexpected SQL: ' + sql);
    },
    release() { calls.push({ sql: 'RELEASE', params: [] }); }
  };
  const pool = { connect: async () => client };
  return { repository: createPremiumRepository(pool), calls };
}

const order = {
  chargeId: 'charge-1',
  telegramUserId: 77,
  plan: 'month',
  stars: 2,
  days: 30
};

test('first Premium grant takes a per-user transaction lock before inserting payment', async () => {
  const h = setup();
  await h.repository.grant(order);
  const lockIndex = h.calls.findIndex(c => c.sql.includes('pg_advisory_xact_lock(7002'));
  const paymentIndex = h.calls.findIndex(c => c.sql.includes('INSERT INTO payments'));
  assert.ok(lockIndex >= 0);
  assert.ok(paymentIndex > lockIndex);
  const event = h.calls.find(c => c.sql.includes('INSERT INTO user_subscription_events'));
  assert.equal(event.params[1], 'activated');
});

test('an existing unexpired subscription is classified as a renewal', async () => {
  const h = setup({ previousExpiry: new Date(Date.now() + 86400000) });
  await h.repository.grant({ ...order, chargeId: 'charge-2' });
  const event = h.calls.find(c => c.sql.includes('INSERT INTO user_subscription_events'));
  assert.equal(event.params[1], 'renewed');
});

test('a repeated identical Telegram charge is idempotent and does not add another event', async () => {
  const h = setup({
    paymentInserted: false,
    existingPayment: { telegram_user_id: '77', plan: 'month', stars: 2, days: 30 }
  });
  const until = await h.repository.grant(order);
  assert.equal(until.toISOString(), '2027-02-01T00:00:00.000Z');
  assert.equal(h.calls.some(c => c.sql.includes('INSERT INTO subscriptions')), false);
  assert.equal(h.calls.some(c => c.sql.includes('INSERT INTO user_subscription_events')), false);
});

test('a reused charge ID with different order details is rejected and rolled back', async () => {
  const h = setup({
    paymentInserted: false,
    existingPayment: { telegram_user_id: '88', plan: 'month', stars: 2, days: 30 }
  });
  await assert.rejects(h.repository.grant(order), /different order details/);
  assert.ok(h.calls.some(c => c.sql === 'ROLLBACK'));
});

test('a failed history insert rolls back the payment and subscription grant', async () => {
  const h = setup({ failEvent: true });
  await assert.rejects(h.repository.grant(order), /event insert failed/);
  assert.ok(h.calls.some(c => c.sql === 'ROLLBACK'));
  assert.ok(h.calls.some(c => c.sql === 'RELEASE'));
});

test('a repeated charge that was already refunded cannot be granted again', async () => {
  const h = setup({
    paymentInserted: false,
    existingPayment: {
      telegram_user_id: '77',
      plan: 'month',
      stars: 2,
      days: 30,
      refunded_at: new Date('2026-12-27T00:00:00.000Z')
    }
  });
  await assert.rejects(h.repository.grant(order), /already been refunded/);
  assert.ok(h.calls.some(c => c.sql === 'ROLLBACK'));
  assert.equal(h.calls.some(c => c.sql.includes('INSERT INTO subscriptions')), false);
});
