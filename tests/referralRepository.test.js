const test = require('node:test');
const assert = require('node:assert/strict');
const { createReferralRepository } = require('../src/repositories/referralRepository');

function harness() {
  const calls = [];
  const pool = {
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes('RETURNING inviter_user_id,referred_user_id,status')) {
        return { rows: [{ inviter_user_id: 11, referred_user_id: 22, status: 'pending' }], rowCount: 1 };
      }
      if (sql.includes("SET status='active',granted_at")) {
        return { rows: [{ inviter_user_id: 11, expires_at: new Date() }], rowCount: 1 };
      }
      if (sql.includes("SET status='suspended'")) {
        return { rows: [{ inviter_user_id: 11, expires_at: new Date() }], rowCount: 1 };
      }
      if (sql.includes("SET status='active',suspended_at")) {
        return { rows: [{ inviter_user_id: 11, expires_at: new Date() }], rowCount: 1 };
      }
      if (sql.includes('COUNT(*)::int AS total')) {
        return { rows: [{ total: 3, active: 1, pending: 1 }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }
  };
  return { repo: createReferralRepository(pool), calls };
}

test('self-referral is rejected before SQL is executed', async () => {
  const h = harness();
  assert.equal(await h.repo.createPending({ inviterUserId: 22, referredUserId: 22 }), null);
  assert.equal(h.calls.length, 0);
});

test('referral can be created only for an existing inviter and only once per referred user', async () => {
  const h = harness();
  const row = await h.repo.createPending({ inviterUserId: 11, referredUserId: 22 });
  assert.equal(row.status, 'pending');
  assert.match(h.calls[0].sql, /EXISTS \(SELECT 1 FROM users/);
  assert.match(h.calls[0].sql, /ON CONFLICT \(referred_user_id\) DO NOTHING/);
  assert.deepEqual(h.calls[0].params, [11, 22]);
});

test('pending referral gets exactly a seven-day reward on activation', async () => {
  const h = harness();
  await h.repo.activatePending(22);
  assert.match(h.calls[0].sql, /NOW\(\)\+INTERVAL '7 days'/);
  assert.match(h.calls[0].sql, /status='pending'/);
});

test('only an active unexpired referral can be suspended', async () => {
  const h = harness();
  await h.repo.suspendByReferredUser(22);
  assert.match(h.calls[0].sql, /status='active' AND expires_at>NOW\(\)/);
});

test('suspended reward can reactivate only before its original expiry', async () => {
  const h = harness();
  await h.repo.reactivateByReferredUser(22);
  assert.match(h.calls[0].sql, /status='suspended' AND expires_at>NOW\(\)/);
  assert.match(h.calls[0].sql, /suspended_at=NULL/);
});

test('inviter summary counts total, active and pending referrals', async () => {
  const h = harness();
  assert.deepEqual(await h.repo.getSummary(11), { total: 3, active: 1, pending: 1 });
});
