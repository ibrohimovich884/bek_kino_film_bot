const test = require('node:test');
const assert = require('node:assert/strict');
const { createAdminStatsRepository } = require('../src/repositories/adminStatsRepository');

function createPoolStub(responses = []) {
  const calls = [];
  return {
    calls,
    async query(sql, params = []) {
      calls.push({ sql, params });
      return responses.shift() || { rows: [], rowCount: 0 };
    }
  };
}

test('overview uses existing tables and returns summary plus top content', async () => {
  const pool = createPoolStub([
    { rows: [{ total_users: 12, movies: 8, video_deliveries: 30 }] },
    { rows: [{ title: 'Film', code: '12345678', viewers: 4, deliveries: 7 }] },
    { rows: [{ complete_movies: 2 }] }
  ]);
  const repo = createAdminStatsRepository(pool);
  const result = await repo.getOverview();

  assert.equal(pool.calls.length, 3);
  assert.equal(result.total_users, 12);
  assert.equal(result.complete_movies, 2);
  assert.equal(result.top_movies[0].deliveries, 7);
  assert.match(pool.calls[0].sql, /content_view_events/);
  assert.doesNotMatch(pool.calls.map(x => x.sql).join('\n'), /INSERT\s+INTO|ALTER\s+TABLE|CREATE\s+TABLE|DROP\s+TABLE/i);
});

test('user listing keeps search and pagination values parameterized', async () => {
  const pool = createPoolStub([
    { rows: [{ telegram_user_id: '123', deliveries: 5, unique_movies: 3 }] },
    { rows: [{ total: 1 }] }
  ]);
  const repo = createAdminStatsRepository(pool);
  const result = await repo.listUsers({ limit: 10, offset: 20, sort: 'recent', search: 'Ali' });

  assert.equal(result.total, 1);
  assert.deepEqual(pool.calls[0].params, ['%Ali%', 10, 20]);
  assert.deepEqual(pool.calls[1].params, ['%Ali%']);
  assert.match(pool.calls[0].sql, /ORDER BY u\.last_seen_at DESC/);
});

test('user detail query uses the Telegram id as a parameter', async () => {
  const pool = createPoolStub([{ rows: [{ telegram_user_id: '123', deliveries: 4 }] }]);
  const repo = createAdminStatsRepository(pool);
  const result = await repo.getUserDetails('123');

  assert.equal(result.deliveries, 4);
  assert.deepEqual(pool.calls[0].params, ['123']);
});

test('movie listing aggregates views and ratings separately to avoid multiplication', async () => {
  const pool = createPoolStub([
    { rows: [{ id: 4, title: 'Film', viewers: 3, deliveries: 9, rating_count: 2 }] },
    { rows: [{ total: 1 }] }
  ]);
  const repo = createAdminStatsRepository(pool);
  const result = await repo.listMovies({ type: 'movie', sort: 'rating', limit: 10, offset: 0 });

  assert.equal(result.items[0].deliveries, 9);
  assert.deepEqual(pool.calls[0].params, ['movie', '%%', 10, 0]);
  assert.match(pool.calls[0].sql, /WITH view_counts AS/);
  assert.match(pool.calls[0].sql, /rating_counts AS/);
});

test('activity query returns recent delivery, new-user and search series', async () => {
  const pool = createPoolStub([
    { rows: [{ viewers_24h: 2, deliveries_24h: 6 }] },
    { rows: [{ day: '2026-12-29', deliveries: 6, viewers: 2 }] },
    { rows: [{ day: '2026-12-29', new_users: 1 }] },
    { rows: [{ day: '2026-12-29', searches: 4 }] }
  ]);
  const repo = createAdminStatsRepository(pool);
  const result = await repo.getActivity();

  assert.equal(pool.calls.length, 4);
  assert.equal(result.summary.viewers_24h, 2);
  assert.equal(result.dailyViews[0].deliveries, 6);
  assert.equal(result.dailyUsers[0].new_users, 1);
  assert.equal(result.dailySearches[0].searches, 4);
});


test('search summary and period history use existing search_logs with Tashkent calendar boundaries', async () => {
  const pool = createPoolStub([
    { rows: [{ total: 40, today: 5, week: 12, month: 27, found: 31, not_found: 9 }] },
    { rows: [{ id: 4, searched_value: 'film', found: true }] },
    { rows: [{ total: 12 }] }
  ]);
  const repo = createAdminStatsRepository(pool);
  const summary = await repo.getSearchSummary();
  const history = await repo.getSearchHistory('week', { limit: 15, offset: 15 });

  assert.equal(summary.total, 40);
  assert.equal(summary.today, 5);
  assert.equal(summary.not_found, 9);
  assert.equal(history.total, 12);
  assert.equal(history.items[0].searched_value, 'film');
  assert.deepEqual(pool.calls[1].params, ['week', 15, 15]);
  assert.deepEqual(pool.calls[2].params, ['week']);
  assert.match(pool.calls[1].sql, /date_trunc\('week', NOW\(\) AT TIME ZONE 'Asia\/Tashkent'\)/);
});

test('search history rejects unsupported period values', async () => {
  const repo = createAdminStatsRepository(createPoolStub());
  await assert.rejects(() => repo.getSearchHistory('year'), /Unknown search period/);
});


test('complete movies require all four available Uzbek qualities on every movie unit', async () => {
  const pool = createPoolStub([
    { rows: [{ id: 1, title: 'Film', code: '12345678', unit_count: 1, video_count: 4 }] },
    { rows: [{ total: 1 }] }
  ]);
  const repo = createAdminStatsRepository(pool);
  const result = await repo.listCompleteMovies(15, 0);

  assert.equal(result.total, 1);
  assert.equal(result.items[0].video_count, 4);
  const sql = pool.calls.map(call => call.sql).join('\\n');
  for (const quality of ['1080p', '720p', '480p', '360p']) {
    assert.match(sql, new RegExp(`LOWER\\(BTRIM\\(m\\.quality\\)\\)='${quality}'`));
  }
  assert.match(sql, /LOWER\\(BTRIM\\(m\\.language\\)\\)='uzbek'/);
  assert.doesNotMatch(sql, /language_count|has_economical/);
});
