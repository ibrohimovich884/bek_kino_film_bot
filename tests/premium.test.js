const test = require('node:test');
const assert = require('node:assert/strict');
const registerPremiumHandlers = require('../src/handlers/user/premium');
const { PLANS } = require('../src/services/premiumPlans');

function setup(premiumRepository = {}) {
  const on = new Map();
  const bot = { on: (name, fn) => on.set(name, fn), command: () => {}, action: () => {} };
  registerPremiumHandlers({ bot, premiumRepository, config: {}, Markup: {}, isAdmin: () => false });
  return on;
}

async function checkout(overrides) {
  const answers = [];
  await setup().get('pre_checkout_query')({
    preCheckoutQuery: { from: { id: 7 }, invoice_payload: 'premium:month:7', currency: 'XTR', total_amount: 2, ...overrides },
    answerPreCheckoutQuery: async ok => answers.push(ok)
  });
  return answers[0];
}

test('plan prices are 2 and 5 stars', () => {
  assert.deepEqual([PLANS.month.stars, PLANS.quarter.stars], [2, 5]);
});

test('pre-checkout accepts only matching orders', async () => {
  assert.equal(await checkout({}), true);
  assert.equal(await checkout({ total_amount: 1 }), false);
  assert.equal(await checkout({ invoice_payload: 'premium:month:8' }), false);
  assert.equal(await checkout({ invoice_payload: 'premium:constructor:7' }), false);
  assert.equal(await checkout({ currency: 'USD' }), false);
});

test('successful payment rejects a payload owned by another Telegram user', async () => {
  let grants = 0;
  const handler = setup({ async grant() { grants++; } }).get('successful_payment');
  const replies = [];
  await handler({
    from: { id: 7 },
    message: { successful_payment: {
      invoice_payload: 'premium:month:8',
      currency: 'XTR',
      total_amount: 2,
      telegram_payment_charge_id: 'charge-invalid-owner'
    } },
    reply: async message => replies.push(message)
  });
  assert.equal(grants, 0);
  assert.match(replies[0], /To‘lov olindi/);
});

test('successful payment rejects an amount that does not match its plan', async () => {
  let grants = 0;
  const handler = setup({ async grant() { grants++; } }).get('successful_payment');
  const replies = [];
  await handler({
    from: { id: 7 },
    message: { successful_payment: {
      invoice_payload: 'premium:month:7',
      currency: 'XTR',
      total_amount: 999,
      telegram_payment_charge_id: 'charge-invalid-amount'
    } },
    reply: async message => replies.push(message)
  });
  assert.equal(grants, 0);
  assert.match(replies[0], /To‘lov olindi/);
});

test('successful payment rejects malformed payloads with extra fields', async () => {
  let grants = 0;
  const handler = setup({ async grant() { grants++; } }).get('successful_payment');
  const replies = [];
  await handler({
    from: { id: 7 },
    message: { successful_payment: {
      invoice_payload: 'premium:month:7:extra',
      currency: 'XTR',
      total_amount: 2,
      telegram_payment_charge_id: 'charge-malformed'
    } },
    reply: async message => replies.push(message)
  });
  assert.equal(grants, 0);
  assert.match(replies[0], /To‘lov olindi/);
});
