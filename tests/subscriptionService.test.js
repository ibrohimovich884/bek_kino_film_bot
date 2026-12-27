const test = require('node:test');
const assert = require('node:assert/strict');
const { createSubscriptionService } = require('../src/services/subscriptionService');

function setup({ statuses = [], channels = [{ chat_id: '-1001', title: 'A', url: 'https://t.me/a' }], premium = null, memberError = null, listError = null } = {}) {
  const calls = [];
  const channelRepository = {
    async list() {
      calls.push(['list']);
      if (listError) throw listError;
      return channels;
    }
  };
  const premiumRepository = {
    async getActiveUntil(userId) {
      calls.push(['premium', userId]);
      return premium;
    }
  };
  const ctx = {
    from: { id: 77 },
    telegram: {
      async getChatMember(chatId, userId) {
        calls.push(['member', chatId, userId]);
        if (memberError) throw memberError;
        const status = statuses.shift() || 'member';
        return typeof status === 'string' ? { status } : status;
      }
    },
    async reply(...args) {
      calls.push(['reply', ...args]);
      return args;
    }
  };
  const Markup = {
    button: {
      url: (text, url) => ({ type: 'url', text, url }),
      callback: (text, callback) => ({ type: 'callback', text, callback })
    },
    inlineKeyboard: buttons => ({ reply_markup: { inline_keyboard: buttons } })
  };
  const service = createSubscriptionService({ Markup, premiumRepository, channelRepository });
  return { ...service, calls, ctx };
}

test('all configured required channels must be joined', async () => {
  const s = setup({ channels: [{ chat_id: '-1001' }, { chat_id: '-1002' }] });
  assert.equal(await s.subscribed(s.ctx), true);
  assert.deepEqual(s.calls.filter(c => c[0] === 'member').map(c => c[1]), [-1001, -1002]);
});

test('one missing channel denies access even if other channels are joined', async () => {
  const s = setup({ channels: [{ chat_id: '-1001' }, { chat_id: '-1002' }], statuses: ['member', 'left'] });
  assert.equal(await s.subscribed(s.ctx), false);
});

test('creator, administrator and member statuses are accepted', async t => {
  for (const status of ['creator', 'administrator', 'member']) {
    await t.test(status, async () => {
      const s = setup({ statuses: [status] });
      assert.equal(await s.subscribed(s.ctx), true);
    });
  }
});

test('restricted member is accepted only when is_member is true', async t => {
  await t.test('is_member true', async () => {
    const s = setup({ statuses: [{ status: 'restricted', is_member: true }] });
    assert.equal(await s.subscribed(s.ctx), true);
  });
  await t.test('is_member false', async () => {
    const s = setup({ statuses: [{ status: 'restricted', is_member: false }] });
    assert.equal(await s.subscribed(s.ctx), false);
  });
});

test('left, kicked and unknown statuses are denied', async t => {
  for (const status of ['left', 'kicked', 'banned', 'unknown']) {
    await t.test(status, async () => {
      const s = setup({ statuses: [status] });
      assert.equal(await s.subscribed(s.ctx), false);
    });
  }
});

test('Telegram membership API errors fail closed', async () => {
  const s = setup({ memberError: new Error('Forbidden') });
  const oldError = console.error;
  console.error = () => {};
  try {
    assert.equal(await s.subscribed(s.ctx), false);
  } finally {
    console.error = oldError;
  }
});

test('active Premium bypasses required channels', async () => {
  const s = setup({ premium: '2027-01-01T00:00:00.000Z' });
  assert.equal(await s.subscribed(s.ctx), true);
  assert.equal(s.calls.some(c => c[0] === 'list'), false);
  assert.equal(s.calls.some(c => c[0] === 'member'), false);
});

test('expired Premium falls through to normal channel checks', async () => {
  const s = setup({ premium: null, statuses: ['left'] });
  assert.equal(await s.subscribed(s.ctx), false);
  assert.equal(s.calls.some(c => c[0] === 'member'), true);
});

test('no configured channels means no mandatory subscription gate', async () => {
  const s = setup({ channels: [] });
  assert.equal(await s.subscribed(s.ctx), true);
});

test('failure to load required channels denies access', async () => {
  const s = setup({ listError: new Error('database unavailable') });
  const oldError = console.error;
  console.error = () => {};
  try {
    assert.equal(await s.subscribed(s.ctx), false);
  } finally {
    console.error = oldError;
  }
});

test('checkSubscription displays the gate and preserves a numeric content code', async () => {
  const s = setup({ statuses: ['left'] });
  assert.equal(await s.checkSubscription(s.ctx, '12345678'), false);
  const reply = s.calls.find(c => c[0] === 'reply');
  const keyboard = reply[2].reply_markup.inline_keyboard.flat();
  assert.ok(keyboard.some(button => button.callback === 'subscription:check:12345678'));
  assert.ok(keyboard.some(button => button.callback === 'subscription:skip:12345678'));
  assert.ok(keyboard.some(button => button.text === '➡️ Obunasiz davom etish'));
});

test('invalid or oversized start codes are not copied into callback data', async () => {
  const s = setup({ statuses: ['left'] });
  await s.showChannels(s.ctx, '123456789');
  const reply = s.calls.find(c => c[0] === 'reply');
  const keyboard = reply[2].reply_markup.inline_keyboard.flat();
  assert.ok(keyboard.some(button => button.callback === 'subscription:check'));
  assert.ok(keyboard.some(button => button.callback === 'subscription:skip'));
});

test('channel-list outage keeps access denied and shows a retry message', async () => {
  const s = setup({ listError: new Error('database unavailable') });
  const oldError = console.error;
  console.error = () => {};
  try {
    assert.equal(await s.checkSubscription(s.ctx, '1234'), false);
    const reply = s.calls.find(c => c[0] === 'reply');
    assert.match(reply[1], /keyinroq urinib ko‘ring/);
  } finally {
    console.error = oldError;
  }
});
