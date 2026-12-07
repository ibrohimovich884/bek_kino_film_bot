const test = require('node:test');
const assert = require('node:assert/strict');
const { escapeHtml, fitCaptionLines, formatDuration } = require('../src/utils/telegram');

test('escapeHtml escapes Telegram HTML special characters', () => {
  assert.equal(escapeHtml('<Film & "test">'), '&lt;Film &amp; &quot;test&quot;&gt;');
});

test('fitCaptionLines preserves the required final line within Telegram limit', () => {
  const caption = fitCaptionLines([
    '🎬 A long movie title',
    'Description '.repeat(120),
    '🔢 Kod: 12345'
  ], 1024);

  assert.ok(caption.length <= 1024);
  assert.ok(caption.endsWith('🔢 Kod: 12345'));
});

test('formatDuration returns a stable human-readable duration', () => {
  assert.equal(formatDuration(65), '01:05');
  assert.equal(formatDuration(3661), '01:01:01');
  assert.equal(formatDuration(null), 'Aniqlanmadi');
});
