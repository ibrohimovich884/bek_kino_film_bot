const { Markup } = require('telegraf');

function homeKeyboard() {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback('📂 Kategoriyalar', 'home:categories'),
      Markup.button.callback('🆕 Yangi kinolar', 'home:new')
    ],
    [
      Markup.button.callback('🔢 Kod orqali qidirish', 'home:search'),
      Markup.button.callback('ℹ️ Yordam', 'home:help')
    ]
  ]);
}

module.exports = { homeKeyboard };
