const test = require('node:test');
const assert = require('node:assert/strict');
const { parseChannelInput } = require('../src/handlers/admin/channels');

test('channel input accepts public and private channels only', () => {
  assert.equal(parseChannelInput('@my_kanal').url, 'https://t.me/my_kanal');
  assert.equal(parseChannelInput('t.me/my_kanal').chat, '@my_kanal');
  assert.equal(parseChannelInput('-1001234567890 https://t.me/+AbC-d_1').chat, -1001234567890);
  assert.equal(parseChannelInput('https://t.me/+AbCdEf'), null);
  assert.equal(parseChannelInput('https://evil.example/kanal'), null);
});
