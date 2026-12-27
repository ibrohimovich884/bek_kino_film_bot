const test = require('node:test');
const assert = require('node:assert/strict');
const registerStartHandler = require('../src/handlers/user/start');

function setup({ allowed = true, isNewUser = false } = {}) {
  let handler;
  const calls = [];
  const bot = { start: fn => { handler = fn; } };
  registerStartHandler({
    bot,
    userRepository: { async registerStart(data) { calls.push(['register', data]); return isNewUser; } },
    checkSubscription: async (...args) => { calls.push(['check', ...args]); return allowed; },
    search: async (...args) => calls.push(['search', ...args]),
    sendHome: async (...args) => calls.push(['home', ...args]),
    registerInvite: async data => calls.push(['invite', data])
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


test('referral deep link is recorded only for a first-time user', async () => {
  const s = setup({ allowed: false, isNewUser: true });
  const ctx = { from: { id: 22 }, startPayload: 'ref_12345' };
  await s.handler(ctx);
  const invite = s.calls.find(c => c[0] === 'invite');
  assert.deepEqual(invite[1], { inviterUserId: 12345, referredUserId: 22, isNewUser: true });
});

test('self-referral link is passed to service, which rejects it safely', async () => {
  const s = setup({ allowed: false, isNewUser: true });
  const ctx = { from: { id: 12345 }, startPayload: 'ref_12345' };
  await s.handler(ctx);
  assert.equal(s.calls.some(c => c[0] === 'invite'), true);
});

test('existing users cannot be attributed again through a referral link', async () => {
  const s = setup({ allowed: false, isNewUser: false });
  const ctx = { from: { id: 22 }, startPayload: 'ref_12345' };
  await s.handler(ctx);
  assert.equal(s.calls.find(c => c[0] === 'invite')[1].isNewUser, false);
});
