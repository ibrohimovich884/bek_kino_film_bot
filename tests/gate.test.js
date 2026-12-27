const test = require('node:test');
const assert = require('node:assert/strict');
const registerGateHandlers = require('../src/handlers/user/gate');

function setup({ subscribed = true, completeReferral = async () => false } = {}) {
  const actions = [];
  const calls = [];
  const bot = { action: (pattern, handler) => actions.push({ pattern, handler }) };
  const Markup = {
    button: { callback: (text, callback) => ({ text, callback }) },
    inlineKeyboard: buttons => ({ reply_markup: { inline_keyboard: buttons } })
  };
  registerGateHandlers({
    bot,
    subscribed: async () => subscribed,
    showChannels: async (...args) => calls.push(['showChannels', ...args]),
    search: async (...args) => calls.push(['search', ...args]),
    sendHome: async (...args) => calls.push(['home', ...args]),
    completePendingReferral: async (...args) => { calls.push(['completeReferral', ...args]); return completeReferral(...args); },
    Markup
  });
  return { actions, calls };
}

async function invoke(actions, callbackData, ctx) {
  const entry = actions.find(item => typeof item.pattern === 'string'
    ? item.pattern === callbackData
    : item.pattern.test(callbackData));
  assert.ok(entry, `handler not found for ${callbackData}`);
  if (entry.pattern instanceof RegExp) {
    ctx.match = callbackData.match(entry.pattern);
  }
  return entry.handler(ctx);
}

function context() {
  const calls = [];
  return {
    calls,
    async answerCbQuery(...args) { calls.push(['answer', ...args]); },
    async reply(...args) { calls.push(['reply', ...args]); }
  };
}

test('subscription check grants access and resumes the original content code', async () => {
  const s = setup({ subscribed: true });
  const ctx = context();
  await invoke(s.actions, 'subscription:check:1234', ctx);
  assert.deepEqual(s.calls, [['completeReferral', ctx], ['search', ctx, '1234']]);
  assert.equal(ctx.calls[0][1], 'Obuna tasdiqlandi');
});

test('subscription check keeps access blocked when any channel is missing', async () => {
  const s = setup({ subscribed: false });
  const ctx = context();
  await invoke(s.actions, 'subscription:check:1234', ctx);
  assert.equal(s.calls.length, 0);
  assert.equal(ctx.calls[0][1], 'Hali hamma kanalga obuna bo‘lmagansiz.');
});

test('subscription check without content code opens the home menu', async () => {
  const s = setup({ subscribed: true });
  const ctx = context();
  await invoke(s.actions, 'subscription:check', ctx);
  assert.deepEqual(s.calls, [['completeReferral', ctx], ['home', ctx]]);
});

test('free continuation rechecks membership and never bypasses the channel gate', async () => {
  const s = setup({ subscribed: false });
  const ctx = context();
  await invoke(s.actions, 'subscription:free:77', ctx);
  assert.deepEqual(s.calls, [['showChannels', ctx, '77']]);
});

test('free continuation resumes only after membership is confirmed', async () => {
  const s = setup({ subscribed: true });
  const ctx = context();
  await invoke(s.actions, 'subscription:free:77', ctx);
  assert.deepEqual(s.calls, [['completeReferral', ctx], ['search', ctx, '77']]);
});

test('skip screen keeps the existing button wording and offers free or Premium paths', async () => {
  const s = setup();
  const ctx = context();
  await invoke(s.actions, 'subscription:skip:42', ctx);
  const reply = ctx.calls.find(c => c[0] === 'reply');
  const buttons = reply[2].reply_markup.inline_keyboard.flat();
  assert.ok(buttons.some(button => button.text === '🆓 Bepul' && button.callback === 'subscription:free:42'));
  assert.ok(buttons.some(button => button.text === '⭐ Premium' && button.callback === 'home:premium'));
});


test('successful subscription callback completes pending referral before resuming', async () => {
  const s = setup({ subscribed: true });
  const ctx = context();
  await invoke(s.actions, 'subscription:check', ctx);
  assert.equal(s.calls[0][0], 'completeReferral');
  assert.equal(s.calls[1][0], 'home');
});
