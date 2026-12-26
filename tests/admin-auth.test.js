const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const registerAdminAuthHandlers = require('../src/handlers/admin/auth');

const scrypt = promisify(crypto.scrypt);

test('legacy four-digit admin password is accepted only to force password change', async () => {
  const password = '1234';
  const salt = '0123456789abcdef0123456789abcdef';
  const key = await scrypt(password, salt, 64);
  const storedHash = salt + ':' + key.toString('hex');

  const commands = new Map();
  const bot = {
    command: (name, handler) => commands.set(name, handler),
    action: () => {}
  };
  const adminUsers = new Set();
  const pendingAdminAuth = new Set([42]);
  const pendingPasswordChange = new Set();
  const adminAuthRepository = {
    getPasswordHash: async () => storedHash,
    getActiveLockSeconds: async () => null,
    clearFailedLogins: async () => {},
    recordFailedLogin: async () => ({ locked_until: null }),
    hasPassword: async () => true,
    deleteAdminSession: async () => {},
    savePasswordHash: async () => {}
  };

  const handlers = registerAdminAuthHandlers({
    bot,
    adminAuthRepository,
    config: {},
    homeKeyboard: () => ({}),
    adminMenuKeyboard: () => ({}),
    adminUsers,
    pendingAdminAuth,
    pendingPasswordChange,
    isAdmin: ctx => adminUsers.has(ctx.from.id)
  });

  const replies = [];
  const ctx = {
    from: { id: 42 },
    chat: { type: 'private' },
    message: { text: password },
    reply: async message => replies.push(message)
  };

  await handlers.handleAdminAuthText(ctx, async () => {});

  assert.equal(pendingAdminAuth.has(42), false);
  assert.equal(adminUsers.has(42), true);
  assert.equal(pendingPasswordChange.has(42), true);
  assert.match(replies[0], /yangi 8–64 belgili parol/);
});
