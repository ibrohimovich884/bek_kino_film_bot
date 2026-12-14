const test = require('node:test');
const assert = require('node:assert/strict');

function fakeBot() {
  const registered = { commands: [], actions: [], listeners: [] };
  return {
    registered,
    command(name, handler) { registered.commands.push({ name, handler }); },
    action(trigger, handler) { registered.actions.push({ trigger, handler }); },
    on(event, handler) { registered.listeners.push({ event, handler }); }
  };
}

test('catalog handlers register publish and catalog-choice commands', () => {
  const { registerCatalogHandlers } = require('../src/handlers/catalogHandlers');
  const bot = fakeBot();

  registerCatalogHandlers({
    bot,
    isAdmin: () => false,
    publishCatalog: async () => ({ published: true }),
    contentByCode: async () => null
  });

  assert.deepEqual(bot.registered.commands.map(item => item.name), ['findtitle', 'publish']);
  assert.equal(bot.registered.actions.length, 1);
});

test('upload and missing handlers preserve their public entry points', () => {
  const { registerContentHandlers } = require('../src/handlers/contentHandlers');
  const bot = fakeBot();

  const result = registerContentHandlers({
    bot,
    isAdmin: () => false,
    pool: {},
    adminSession: async () => null,
    config: {},
    Markup: {},
    homeKeyboard: () => ({}),
    catalogNotFound: async () => {},
    publishCatalog: async () => ({}),
    uniqueUploadCode: async () => '123456',
    detectVideoQuality: () => null,
    extractVideoMetadata: () => ({}),
    escapeHtml: value => String(value),
    fitCaptionLines: value => value.join('\n'),
    formatDuration: () => '00:00'
  });

  assert.equal(typeof result.showUploadContents, 'function');
  assert.ok(bot.registered.commands.some(item => item.name === 'upload'));
  assert.ok(bot.registered.commands.some(item => item.name === 'missing'));
  assert.deepEqual(bot.registered.listeners.map(item => item.event), ['video', 'document']);
});

test('admin menu handlers register the existing management actions', () => {
  const { registerAdminMenuHandlers } = require('../src/handlers/adminMenuHandlers');
  const bot = fakeBot();

  registerAdminMenuHandlers({
    bot,
    isAdmin: () => false,
    pool: {},
    Markup: {},
    adminMenuKeyboard: () => ({}),
    homeKeyboard: () => ({}),
    sendStats: async () => {},
    showUploadContents: async () => {}
  });

  const actionNames = bot.registered.actions.map(item => item.trigger);
  assert.ok(actionNames.includes('admin:add'));
  assert.ok(actionNames.includes('admin:upload'));
  assert.ok(actionNames.includes('admin:stats'));
  assert.ok(actionNames.includes('admin:commands'));
  assert.ok(actionNames.includes('admin:logout'));
});
