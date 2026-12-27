const test = require('node:test');
const assert = require('node:assert/strict');
const { createChannelRepository } = require('../src/repositories/channelRepository');

function poolHarness() {
  const calls = [];
  let markerInserted = false;
  let rows = [{ chat_id: '-1001', url: 'https://t.me/channel', title: 'Channel' }];
  const pool = {
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.startsWith('SELECT chat_id')) return { rows };
      if (sql.startsWith('INSERT INTO bot_settings')) {
        if (markerInserted) return { rowCount: 0, rows: [] };
        markerInserted = true;
        return { rowCount: 1, rows: [] };
      }
      if (sql.startsWith('INSERT INTO required_channels')) {
        return { rowCount: 1, rows: [] };
      }
      if (sql.startsWith('DELETE FROM required_channels')) {
        return { rowCount: params[0] === '-1001' ? 1 : 0, rows: [] };
      }
      throw new Error('Unexpected SQL: ' + sql);
    }
  };
  return { pool, calls };
}

test('list reads persisted required channels in deterministic order', async () => {
  const h = poolHarness();
  const repo = createChannelRepository(h.pool);
  const rows = await repo.list();
  assert.equal(rows.length, 1);
  assert.match(h.calls[0].sql, /ORDER BY created_at,chat_id/);
});

test('save uses parameterized SQL and upserts by chat ID', async () => {
  const h = poolHarness();
  const repo = createChannelRepository(h.pool);
  await repo.save({ chatId: -1002, url: 'https://t.me/new', title: 'New' });
  assert.match(h.calls[0].sql, /ON CONFLICT \(chat_id\) DO UPDATE/);
  assert.deepEqual(h.calls[0].params, [-1002, 'https://t.me/new', 'New']);
});

test('remove reports whether a channel row was actually deleted', async () => {
  const h = poolHarness();
  const repo = createChannelRepository(h.pool);
  assert.equal(await repo.remove('-1001'), true);
  assert.equal(await repo.remove('-1002'), false);
});

test('legacy environment channel is imported only once', async () => {
  const h = poolHarness();
  const repo = createChannelRepository(h.pool);
  await repo.importFromEnv({ chatId: -1001, url: 'https://t.me/channel' });
  await repo.importFromEnv({ chatId: -1001, url: 'https://t.me/channel' });
  assert.equal(h.calls.filter(c => c.sql.startsWith('INSERT INTO bot_settings')).length, 2);
  assert.equal(h.calls.filter(c => c.sql.startsWith('INSERT INTO required_channels')).length, 1);
});

test('environment import is skipped when required values are missing', async () => {
  const h = poolHarness();
  const repo = createChannelRepository(h.pool);
  await repo.importFromEnv({ chatId: null, url: 'https://t.me/channel' });
  await repo.importFromEnv({ chatId: -1001, url: null });
  assert.equal(h.calls.length, 0);
});
