const test = require('node:test');
const assert = require('node:assert/strict');
const registerAdminChannelHandlers = require('../src/handlers/admin/channels');
const { parseChannelInput } = registerAdminChannelHandlers;

test('channel input accepts public and private channels only', () => {
  assert.equal(parseChannelInput('@my_kanal').url, 'https://t.me/my_kanal');
  assert.equal(parseChannelInput('t.me/my_kanal').chat, '@my_kanal');
  assert.equal(parseChannelInput('-1001234567890 https://t.me/+AbC-d_1').chat, -1001234567890);
  assert.equal(parseChannelInput('https://t.me/+AbCdEf'), null);
  assert.equal(parseChannelInput('https://evil.example/kanal'), null);
});

test('public channel usernames must follow Telegram 5–32 character limits', () => {
  assert.equal(parseChannelInput('@abcd'), null);
  assert.equal(parseChannelInput('@abcde').chat, '@abcde');
  assert.equal(parseChannelInput('@' + 'a'.repeat(32)).chat.length, 33);
  assert.equal(parseChannelInput('@' + 'a'.repeat(33)), null);
});

function adminHarness({ existing = [], botStatus = 'administrator', chatId = -1001234567890 } = {}) {
  const calls = [];
  const bot = { command() {}, action() {} };
  const channelRepository = {
    async list() { return existing; },
    async save(data) { calls.push(['save', data]); },
    async remove(id) { calls.push(['remove', id]); }
  };
  const adminSessions = {
    async start() { calls.push(['session-start']); },
    async deleteByTelegramUserId() { calls.push(['session-delete']); }
  };
  const Markup = {
    button: { callback: (text, callback) => ({ text, callback }) },
    inlineKeyboard: buttons => ({ reply_markup: { inline_keyboard: buttons } })
  };
  const handler = registerAdminChannelHandlers({
    bot, channelRepository, adminSessions, Markup, isAdmin: () => true
  });
  const ctx = {
    from: { id: 55 },
    botInfo: { id: 999 },
    telegram: {
      async getChat(input) {
        calls.push(['getChat', input]);
        return { id: chatId, title: 'Test channel' };
      },
      async getChatMember(id, userId) {
        calls.push(['getChatMember', id, userId]);
        return { status: botStatus };
      }
    },
    async reply(...args) { calls.push(['reply', ...args]); }
  };
  return { handler, ctx, calls };
}

test('channel can be added only after Telegram confirms the bot is an administrator', async () => {
  const s = adminHarness();
  await s.handler.handleChannelText(s.ctx, { step: 'subchannel_add' }, '@my_kanal');
  assert.ok(s.calls.some(c => c[0] === 'getChatMember' && c[1] === -1001234567890 && c[2] === 999));
  assert.ok(s.calls.some(c => c[0] === 'save'));
  assert.ok(s.calls.some(c => c[0] === 'session-delete'));
});

test('channel add is rejected if the bot is only a member', async () => {
  const s = adminHarness({ botStatus: 'member' });
  await s.handler.handleChannelText(s.ctx, { step: 'subchannel_add' }, '@my_kanal');
  assert.equal(s.calls.some(c => c[0] === 'save'), false);
  assert.ok(s.calls.some(c => c[0] === 'reply' && c[1].startsWith('Kanalni tekshirib')));
});

test('channel add is rejected when the ten-channel limit is reached', async () => {
  const existing = Array.from({ length: 10 }, (_, i) => ({ chat_id: -1000000000000 - i }));
  const s = adminHarness({ existing });
  await s.handler.handleChannelText(s.ctx, { step: 'subchannel_add' }, '@my_kanal');
  assert.equal(s.calls.some(c => c[0] === 'save'), false);
  assert.ok(s.calls.some(c => c[0] === 'reply' && c[1].includes('10 ta kanal')));
});

test('existing channel can be updated when the ten-channel limit is reached', async () => {
  const existing = Array.from({ length: 10 }, (_, i) => ({ chat_id: i === 0 ? -1001234567890 : -1000000000000 - i }));
  const s = adminHarness({ existing });
  await s.handler.handleChannelText(s.ctx, { step: 'subchannel_add' }, '@my_kanal');
  assert.ok(s.calls.some(c => c[0] === 'save'));
});

test('non-channel text is ignored outside the channel-add session', async () => {
  const s = adminHarness();
  assert.equal(await s.handler.handleChannelText(s.ctx, { step: 'other' }, 'hello'), undefined);
  assert.equal(s.calls.length, 0);
});
