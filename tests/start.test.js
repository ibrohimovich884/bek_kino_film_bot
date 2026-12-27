const test = require('node:test');
const assert = require('node:assert/strict');
const registerStartHandler = require('../src/handlers/user/start');

function setup({ allowed = true } = {}) {
  let handler;
  const calls = [];
  const bot = { start: fn => { handler = fn; } };
  registerStartHandler({
    bot,
    userRepository: { async registerStart(data) { calls.push(['register', data]); } },
    checkSubscription: async (...args) => { calls.push(['check', ...args]); return allowed; },
    search: async (...args) => calls.push(['search', ...args]),
    sendHome: async (...args) => calls.push(['home', ...args])
  });
  return { handler, calls };
}

test('/start registers the user before checking membership', async () => {
  const s = setup({ allowed: false });
  const ctx = { from: { id: 9, first_name: 'Test', username: 'tester' } };
  await s.handler(ctx);
  assert.equal(s.calls[0][0], 'register');
  assert.equal(s.calls[1][0], 'check');
  assert.equal(s.calls.some(c => c[0] === 'home'), false);
});

test('/start with a numeric deep link blocks content until subscribed', async () => {
  const s = setup({ allowed: false });
  const ctx = { from: { id: 9 }, startPayload: '12345' };
  await s.handler(ctx);
  assert.deepEqual(s.calls.map(c => c[0]), ['register', 'check']);
  assert.equal(s.calls[1][2], '12345');
});

test('/start with a numeric deep link opens the requested content after subscription', async () => {
  const s = setup({ allowed: true });
  const ctx = { from: { id: 9 }, startPayload: '12345' };
  await s.handler(ctx);
  assert.deepEqual(s.calls.map(c => c[0]), ['register', 'check', 'search']);
  assert.equal(s.calls[2][2], '12345');
});

test('/start without a payload opens home only after the channel check', async () => {
  const s = setup({ allowed: true });
  const ctx = { from: { id: 9 } };
  await s.handler(ctx);
  assert.deepEqual(s.calls.map(c => c[0]), ['register', 'check', 'home']);
});

test('invalid deep-link payload is not treated as a content code', async () => {
  const s = setup({ allowed: true });
  const ctx = { from: { id: 9 }, startPayload: '12abc' };
  await s.handler(ctx);
  assert.equal(s.calls.some(c => c[0] === 'search'), false);
  assert.equal(s.calls.at(-1)[0], 'home');
});
