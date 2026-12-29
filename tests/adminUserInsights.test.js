const test = require('node:test');
const assert = require('node:assert/strict');
const { createAdminStatsRepository } = require('../src/repositories/adminStatsRepository');
const { createRatingRepository } = require('../src/repositories/ratingRepository');

function stubPool(responses) {
  const calls = [];
  return {
    calls,
    async query(sql, params = []) {
      calls.push({ sql, params });
      return responses.shift() || { rows: [], rowCount: 0 };
    }
  };
}

test('user activity returns watched deliveries, searches, favorites and ratings from existing tables', async () => {
  const pool = stubPool([{ rows: [{ title: 'Film' }] }, { rows: [{ total: 1 }] }]);
  const repo = createAdminStatsRepository(pool);
  const result = await repo.getUserActivity('123', 'watched', { limit: 10, offset: 0 });
  assert.equal(result.items[0].title, 'Film');
  assert.match(pool.calls[0].sql, /content_view_events/);
  assert.deepEqual(pool.calls[0].params, ['123', 10, 0]);
  assert.match(pool.calls[1].sql, /COUNT\(DISTINCT content_id\)/);
});

test('rating summary hides average until ten unique users have rated', async () => {
  const pool = stubPool([{ rows: [{ average: null, count: 9 }] }]);
  const repo = createRatingRepository(pool);
  const summary = await repo.getSummary(7);
  assert.equal(summary.average, null);
  assert.equal(summary.count, 9);
  assert.match(pool.calls[0].sql, /COUNT\(DISTINCT telegram_user_id\)>=10/);
});

test('rating prompt does not expose an average or vote count below ten', async () => {
  const pool = stubPool([{ rows: [{ title: 'Film', average: null, count: 0, my_rating: 4 }] }]);
  const repo = createRatingRepository(pool);
  const prompt = await repo.getPromptDetails(7, '123');
  assert.equal(prompt.average, null);
  assert.equal(prompt.count, 0);
  assert.match(pool.calls[0].sql, /COUNT\(DISTINCT r.telegram_user_id\)>=10/);
});
