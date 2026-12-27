const test = require('node:test');
const assert = require('node:assert/strict');
const { createCatalogService } = require('../src/services/catalogService');
const { escapeHtml, fitCaptionLines } = require('../src/utils/telegram');

async function publish(variants) {
  const sent = [];
  const content = {
    status: 'active', poster_file_id: 'poster', code: '1234', title: 'Test', year: 2001,
    country: 'AQSH', duration_minutes: 106, age_rating: '13+', categories: ['Jangari', 'Qo‘rqinchli'],
    description: 'Janrlar: JANGARI. Rejissyor: J. J. Abrams. Birinchi gap. Ikkinchi gap. Uchinchi gap.'
  };
  const service = createCatalogService({
    contentRepository: { findPublishableById: async () => content, updatePublicMessage: async () => {} },
    mediaRepository: { listAvailableFormatsByContent: async () => variants },
    config: { catalogChannelId: -1, botUsername: 'test_bot' },
    bot: { telegram: { sendPhoto: async (chat, file, options) => { sent.push(options); return { chat: { id: chat }, message_id: 1 }; } } },
    escapeHtml, fitCaptionLines
  });
  await service.publishCatalog(1);
  return sent[0];
}

test('catalog post uses the new format with a text link and no button', async () => {
  const options = await publish([{ language: 'O‘zbekcha', quality: '720p' }]);
  assert.equal(options.caption, [
    '🎬 <b>Test</b> (2001)', '', '📝 Birinchi gap. Ikkinchi gap.', '',
    '🎭 #Jangari #Qorqinchli', '🌍 AQSH', '⏳ 106 daqiqa · 13+', '🌐 O‘zbekcha · 720p', '',
    '🔑 Kod: <code>1234</code>', '▶️ <a href="https://t.me/test_bot?start=1234">BEK KINO bot</a>'
  ].join('\n'));
  assert.equal(options.reply_markup, undefined);
  assert.equal(options.protect_content, undefined);
});

test('coming-soon post shows the title', async () => {
  const options = await publish([]);
  assert.match(options.caption, /TEZ KUNDA/);
  assert.match(options.caption, /Test<\/b>|Test \(2001\)/);
  assert.equal(options.reply_markup, undefined);
});
