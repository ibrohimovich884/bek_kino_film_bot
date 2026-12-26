// Foydalanuvchi menyusi, yordam va obuna tekshiruvi.
module.exports = function registerUserMenuHandlers({ bot, checkSubscription, subscribed, sendHome, homeKeyboard }) {
  bot.command('help',async ctx=>{
    if (!(await checkSubscription(ctx))) return;
    return ctx.reply('ℹ️ <b>Botdan foydalanish</b>\\n1. Kino kodini yuboring.\\n2. Qism yoki epizodni tanlang.\\n3. Til va sifatni tanlang.\\n4. Video avtomatik yuboriladi.\\n\\nKategoriyalar va yangi kinolarni menyudan ochishingiz mumkin.',{parse_mode:'HTML',...homeKeyboard()});
  });
  bot.command('search',ctx=>ctx.reply('🔢 Kino kodini yuboring. Qidiruv faqat kod orqali ishlaydi.',homeKeyboard()));
  bot.action('home',async ctx=>{
    await ctx.answerCbQuery();
    if (!(await checkSubscription(ctx))) return;
    return sendHome(ctx);
  });
  bot.action('home:search',async ctx=>{
    await ctx.answerCbQuery();
    return ctx.reply('🔢 Kino kodini yuboring (1–8 raqam).',homeKeyboard());
  });
  bot.action('home:help',async ctx=>{
    await ctx.answerCbQuery();
    return ctx.reply('ℹ️ <b>Botdan foydalanish</b>\\n1. Kino kodini yuboring.\\n2. Qism yoki epizodni tanlang.\\n3. Til va sifatni tanlang.\\n4. Video avtomatik yuboriladi.',{parse_mode:'HTML',...homeKeyboard()});
  });
  bot.action('subscription:check',async ctx=>{
    if (await subscribed(ctx)) { await ctx.answerCbQuery('Obuna tasdiqlandi'); return ctx.reply('✅ Endi kino kodini yuboring.'); }
    return ctx.answerCbQuery('Obuna aniqlanmadi.',{show_alert:true});
  });
};
