const test = require('node:test');
const assert = require('node:assert/strict');
const registerPremiumHandlers = require('../src/handlers/user/premium');
const { PLANS } = require('../src/services/premiumPlans');

function setup() {
  const on = new Map();
  const bot = { on: (name, fn) => on.set(name, fn), command: () => {}, action: () => {} };
  registerPremiumHandlers({ bot, premiumRepository: {}, config: {}, Markup: {}, isAdmin: () => false });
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
