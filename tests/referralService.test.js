const test = require('node:test');
const assert = require('node:assert/strict');
const { createReferralService } = require('../src/services/referralService');

function setup({ member = true, pendingActivation = true } = {}) {
  const calls = [];
  const repo = {
    async createPending(data) { calls.push(['createPending', data]); return { status: 'pending' }; },
    async activatePending(id) {
      calls.push(['activatePending', id]);
      return pendingActivation ? { inviter_user_id: 10, expires_at: new Date() } : null;
    },
    async suspendByReferredUser(id) {
      calls.push(['suspend', id]);
      return { inviter_user_id: 10, expires_at: new Date() };
    },
    async reactivateByReferredUser(id) {
      calls.push(['reactivate', id]);
      return { inviter_user_id: 10, expires_at: new Date() };
    },
    async getSummary(id) { calls.push(['summary', id]); return { total: 2, active: 1, pending: 0 }; }
  };
  const bot = { telegram: { async sendMessage(id, message) { calls.push(['notify', id, message]); } } };
  const service = createReferralService({
    bot,
    referralRepository: repo,
    channelRepository: { async list() { return [{ chat_id: '-1001' }]; } },
    channelsSubscribedForUser: async (ctx, id) => { calls.push(['membership', id]); return member; },
    Markup: {
      button: {
        url: (text, url) => ({ text, url }),
        callback: (text, callback) => ({ text, callback })
      },
      inlineKeyboard: buttons => ({ reply_markup: { inline_keyboard: buttons } })
    }
  });
  return { service, calls };
}

test('only a first-time user can be attributed to a referral', async () => {
  const h = setup();
  assert.equal(await h.service.registerInvite({ inviterUserId: 10, referredUserId: 20, isNewUser: false }), null);
  assert.equal(h.calls.length, 0);
  await h.service.registerInvite({ inviterUserId: 10, referredUserId: 20, isNewUser: true });
  assert.equal(h.calls[0][0], 'createPending');
});

test('pending referral activates only after every required channel is joined', async () => {
  const h = setup({ member: false });
  assert.equal(await h.service.completePending({ from: { id: 20 } }), false);
  assert.equal(h.calls.some(c => c[0] === 'activatePending'), false);
});

test('successful channel membership grants inviter seven-day reward and sends notifications', async () => {
  const h = setup();
  assert.equal(await h.service.completePending({ from: { id: 20 } }), true);
  assert.ok(h.calls.some(c => c[0] === 'notify' && c[1] === 10 && c[2].includes('7 kunlik')));
  assert.ok(h.calls.some(c => c[0] === 'notify' && c[1] === 20));
});

test('leaving a required channel suspends the reward and sends the requested warning', async () => {
  const h = setup();
  const ctx = { update: { chat_member: {
    chat: { id: -1001 },
    new_chat_member: { user: { id: 20 }, status: 'left' }
  } } };
  assert.equal(await h.service.handleMembershipUpdate(ctx), true);
  const message = h.calls.find(c => c[0] === 'notify' && c[1] === 10)[2];
  assert.match(message, /obunangiz.*vaqtincha bekor qilindi/);
  assert.match(message, /qayta kirib/);
});

test('rejoining all required channels reactivates the remaining reward time', async () => {
  const h = setup({ pendingActivation: false });
  const ctx = { update: { chat_member: {
    chat: { id: -1001 },
    new_chat_member: { user: { id: 20 }, status: 'member' }
  } } };
  assert.equal(await h.service.handleMembershipUpdate(ctx), true);
  assert.ok(h.calls.some(c => c[0] === 'reactivate' && c[1] === 20));
  assert.ok(h.calls.some(c => c[0] === 'notify' && c[1] === 10 && c[2].includes('qayta faollashdi')));
});

test('blocking the bot suspends the referral reward', async () => {
  const h = setup();
  const ctx = { update: { my_chat_member: {
    chat: { id: 20, type: 'private' },
    new_chat_member: { status: 'kicked' }
  } } };
  assert.equal(await h.service.handleMembershipUpdate(ctx), true);
  assert.ok(h.calls.some(c => c[0] === 'suspend' && c[1] === 20));
});

test('invite page creates a personal deep link and share URL', async () => {
  const h = setup();
  const replies = [];
  const ctx = {
    from: { id: 10 },
    botInfo: { username: 'bek_kino_film_bot' },
    async reply(...args) { replies.push(args); }
  };
  await h.service.showInvite(ctx);
  assert.match(replies[0][0], /start=ref_10/);
  assert.ok(replies[0][1].reply_markup.inline_keyboard.flat().some(b => b.text === '📨 Do‘stga yuborish'));
});
