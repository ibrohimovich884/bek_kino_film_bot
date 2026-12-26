// Foydalanuvchi menyusi, yordam va obuna tekshiruvi.
const { Markup } = require('telegraf');\n\nmodule.exports = function registerUserMenuHandlers({ bot, checkSubscription, subscribed, sendHome, homeKeyboard }) {
  const searchPrompt = '🔢 Kino kodini yuboring (1–8 raqam).';
  const searchCancelKeyboard = () => Markup.inlineKeyboard([
    [Markup.button.callback('❌ Qidiruvni bekor qilish', 'home:search:cancel')]
  ]);

  bot.command('help', async ctx => {
    if (!(await checkSubscription(ctx))) return;
    const helpText = [
      'ℹ️ <b>Botdan foydalanish</b>',
      '',
      '1. Kino kodini yuboring.',
      '2. Film yoki serial qismini tanlang.',
      '3. Kerakli til va video sifatini tanlang.',
      '4. Bot videoni yuboradi.',
      '',
      'Kategoriyalar, yangi kinolar va mashhur kinolarni menyudan topishingiz mumkin.',
      'Kino qidirish uchun 🔍 Kino qidirish tugmasini bosing.'
    ].join('\\n');
    return ctx.reply(helpText, { parse_mode: 'HTML', ...homeKeyboard() });
  });

  bot.command('search', async ctx => {
    if (!(await checkSubscription(ctx))) return;
    return ctx.reply(searchPrompt, Markup.inlineKeyboard([
      [Markup.button.callback('❌ Qidiruvni bekor qilish', 'home:search:cancel')]
    ]));
  });

  bot.action('home', async ctx => {
    await ctx.answerCbQuery();
    if (!(await checkSubscription(ctx))) return;
    return sendHome(ctx);
  });

  bot.action('home:search', async ctx => {
    await ctx.answerCbQuery();
    if (!(await checkSubscription(ctx))) return;
    return ctx.editMessageText(searchPrompt, Markup.inlineKeyboard([
      [Markup.button.callback('❌ Qidiruvni bekor qilish', 'home:search:cancel')]
    ]));
  });

  bot.action('home:search:cancel', async ctx => {
    await ctx.answerCbQuery('Qidiruv bekor qilindi');
    if (!(await checkSubscription(ctx))) return;
    return ctx.editMessageText(
      '🎬 <b>BEK KINO FILM</b>\\n\\nKino kodini yuboring yoki quyidagi bo‘limlardan birini tanlang.',
      { parse_mode: 'HTML', ...homeKeyboard() }
    );
  });

  bot.action('home:help', async ctx => {
    await ctx.answerCbQuery();
    if (!(await checkSubscription(ctx))) return;
    const helpText = [
      'ℹ️ <b>Botdan foydalanish</b>',
      '',
      '1. Kino kodini yuboring.',
      '2. Film yoki serial qismini tanlang.',
      '3. Kerakli til va video sifatini tanlang.',
      '4. Bot videoni yuboradi.'
    ].join('\\n');
    return ctx.editMessageText(helpText, {
      parse_mode: 'HTML',
      ...Markup.inlineKeyboard([[Markup.button.callback('🏠 Bosh menyu', 'home')]])
    });
  });

  bot.action('subscription:check', async ctx => {
    if (await subscribed(ctx)) {
      await ctx.answerCbQuery('Obuna tasdiqlandi');
      return ctx.reply('✅ Endi kino kodini yuboring.');
    }
    return ctx.answerCbQuery('Obuna aniqlanmadi.', { show_alert: true });
  });
};