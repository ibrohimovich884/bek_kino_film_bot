const { Markup } = require('telegraf');

function homeKeyboard() {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback('🔍 Kino qidirish', 'home:search'),
      Markup.button.callback('🔥 Mashhur kinolar', 'home:popular')
    ],
    [
      Markup.button.callback('🆕 Yangi kinolar', 'home:new'),
      Markup.button.callback('📂 Kategoriyalar', 'home:categories')
    ],
    [
      Markup.button.callback('⭐ Top reyting', 'home:top'),
      Markup.button.callback('❤️ Sevimlilar', 'home:favorites')
    ],
    [
      Markup.button.callback('👤 Mening profilim', 'home:profile'),
      Markup.button.callback('🕘 Ko‘rish tarixi', 'home:history')
    ],
    [
      Markup.button.callback('🤝 Do‘st taklif qilish', 'home:invite')
    ],
    [
      Markup.button.callback('⭐ Premium', 'home:premium'),
      Markup.button.callback('ℹ️ Yordam', 'home:help')
    ]
  ]);
}

function adminMenuKeyboard() {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback('➕ Kino qo‘shish', 'admin:add'),
      Markup.button.callback('📤 Video yuklash', 'admin:upload')
    ],
    [
      Markup.button.callback('📊 Statistika', 'admin:stats'),
      Markup.button.callback('🧰 Buyruqlar', 'admin:commands')
    ],
    [Markup.button.callback('🎯 Yetishmayotgan qismlar', 'admin:missing')],
    [Markup.button.callback('📢 Obuna kanallari', 'admin:channels')],
    [Markup.button.callback('🚪 Admin rejimidan chiqish', 'admin:logout')]
  ]);
}

module.exports = { homeKeyboard, adminMenuKeyboard };
