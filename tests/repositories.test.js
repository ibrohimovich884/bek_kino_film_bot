const test = require('node:test');
const assert = require('node:assert/strict');
const { createContentRepository } = require('../src/repositories/contentRepository');
const { createMediaRepository } = require('../src/repositories/mediaRepository');
const { createUserRepository } = require('../src/repositories/userRepository');
const { createRatingRepository } = require('../src/repositories/ratingRepository');
const { createFavoriteRepository } = require('../src/repositories/favoriteRepository');
const { createHistoryRepository } = require('../src/repositories/historyRepository');
const { createViewEventRepository } = require('../src/repositories/viewEventRepository');

function createPoolStub() {
  const calls = [];
  return {
    calls,
    async query(sql, params = []) {
      calls.push({ sql, params });
      return { rows: [], rowCount: 0 };
    }
  };
}

test('content repository uses parameterized queries for lookups and catalog lists', async () => {
  const pool = createPoolStub();
  const repo = createContentRepository(pool);
  await repo.findByCode('12345678');
  await repo.findPublishableById(12);
  await repo.findActiveByCode('12345678');
  await repo.findCodeById(12);
  await repo.findActiveUnit(3);
  await repo.listActiveByCategory(2);
  await repo.listNewestAvailable();
  await repo.listCategoriesWithAvailableContent();
  await repo.listPopularAvailable();
  await repo.listTopRatedAvailable();
  assert.equal(pool.calls.length, 10);
  assert.deepEqual(pool.calls[0].params, ['12345678']);
  assert.deepEqual(pool.calls[4].params, [3]);
  assert.ok(pool.calls.every(call => !/\$\{/.test(call.sql)));
});

test('media repository keeps content and variant ids parameterized', async () => {
  const pool = createPoolStub();
  const repo = createMediaRepository(pool);
  await repo.hasAvailableForContent(12);
  await repo.listUnitsWithAvailableVariants(12);
  await repo.listAvailableByUnit(4);
  await repo.listAvailableFormatsByContent(12);
  await repo.findAvailableForDelivery(9);
  assert.equal(pool.calls.length, 5);
  assert.deepEqual(pool.calls.map(call => call.params), [[12],[12],[4],[12],[9]]);
});

test('user, rating, favorites and history repositories preserve identifiers as parameters', async () => {
  const pool = createPoolStub();
  const users = createUserRepository(pool);
  const ratings = createRatingRepository(pool);
  const favorites = createFavoriteRepository(pool);
  const history = createHistoryRepository(pool);
  const viewEvents = createViewEventRepository(pool);

  await users.touch({ telegramUserId: 101, firstName: 'Test', username: 'test' });
  await users.registerStart({ telegramUserId: 101, firstName: 'Test', username: 'test' });
  await users.getProfileSummary(101);
  await users.logSearch({ telegramUserId: 101, contentId: 12, searchedValue: '12345678', found: true });
  await ratings.getSummary(12);
  await ratings.getUserRating(12, 101);
  await ratings.getPromptDetails(12, 101);
  await ratings.saveRating(12, 101, 5);
  await ratings.getActiveContentTitle(12);
  await favorites.exists(12, 101);
  await favorites.listByUser(101);
  await favorites.remove(12, 101);
  await favorites.addIfContentExists(12, 101);
  await history.listByUser(101);
  await history.clearByUser(101);
  await viewEvents.recordView(12, 101);

  assert.equal(pool.calls.length, 17);
  assert.deepEqual(pool.calls[0].params, [101, 'Test', 'test']);
  assert.deepEqual(pool.calls[1].params, [101, 'Test', 'test']);
  assert.deepEqual(pool.calls[3].params, [101]);
  assert.deepEqual(pool.calls[4].params, [101, 12, '12345678', true]);
  assert.deepEqual(pool.calls[8].params, [12, 101, 5]);
  assert.deepEqual(pool.calls[16].params, [101, 12]);
  assert.match(pool.calls[16].sql, /INSERT INTO user_watch_history/);
  assert.match(pool.calls[16].sql, /INSERT INTO content_view_events/);
  assert.doesNotMatch(pool.calls[16].sql, /content_views/);
  assert.ok(pool.calls.every(call => Array.isArray(call.params)));
});
