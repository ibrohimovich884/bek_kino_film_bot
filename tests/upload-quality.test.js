const test = require('node:test');
const assert = require('node:assert/strict');
const register = require('../src/handlers/admin/upload');

function setup() {
  let session = { step: 'upload_video', data: { unit_id: 1, language: 'Uzbek' } };
  const actions = [], replies = [], handlers = {};
  const bot = { action: (trigger, fn) => actions.push([trigger, fn]), command: () => {}, on: (type, fn) => { handlers[type] = fn; } };
  const pool = { query: async (sql, params) => {
    if (sql.includes("step='upload_quality',data=$2")) session = { step: 'upload_quality', data: JSON.parse(params[1]) };
    return { rowCount: 0, rows: [] };
  } };
  const Markup = { button: { callback: (text, data) => ({ text, data }) }, inlineKeyboard: rows => ({ rows }) };
  register({ bot, pool, config: {}, Markup, adminSession: async () => session, isAdmin: () => true,
    detectVideoQuality: () => '480p', extractVideoMetadata: () => ({}) });
  const ctx = { from: { id: 1 }, reply: async (text, extra) => replies.push({ text, extra }) };
  return { actions, replies, handlers, ctx, session: () => session };
}

test('every uploaded video asks to confirm the quality', async () => {
  const t = setup();
  await t.handlers.video({ ...t.ctx, message: { message_id: 7, video: { file_size: 10 } } });
  assert.equal(t.session().step, 'upload_quality');
  assert.match(t.replies[0].text, /480p/);
  assert.deepEqual(t.replies[0].extra.rows.flat().map(b => b.data), [
    'uploadquality:7:480p', 'uploadquality:7:360p', 'uploadquality:7:480p',
    'uploadquality:7:720p', 'uploadquality:7:1080p', 'uploadcancel'
  ]);
});

test('a button from an older video is rejected', async () => {
  const t = setup();
  await t.handlers.video({ ...t.ctx, message: { message_id: 8, video: {} } });
  const [trigger, handler] = t.actions.find(([re]) => re instanceof RegExp && re.source.startsWith('^uploadquality'));
  let answer;
  await handler({ ...t.ctx, match: 'uploadquality:7:720p'.match(trigger), answerCbQuery: async text => { answer = text; } });
  assert.match(answer, /eskirgan/);
});
