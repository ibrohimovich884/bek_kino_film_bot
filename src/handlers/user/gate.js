// Majburiy obuna ekrani: tekshirish, obunasiz davom etish va tarif tanlash.
const { FREE_DAILY_LIMIT } = require('../../services/premiumPlans');

module.exports = function registerGateHandlers({ bot, subscribed, showChannels, search, sendHome, Markup, completePendingReferral = async () => false }) {
  const proceed = (ctx, code) => (code ? search(ctx, code) : sendHome(ctx));

  bot.action(/^subscription:check(?::(\d{1,8}))?$/, async ctx => {
    if (!(await subscribed(ctx))) {
      return ctx.answerCbQuery('Hali hamma kanalga obuna bo‘lmagansiz.', { show_alert: true });
    }
    await completePendingReferral(ctx);
    await ctx.answerCbQuery('Obuna tasdiqlandi');
    return proceed(ctx, ctx.match[1]);
  });

  bot.action(/^subscription:skip(?::(\d{1,8}))?$/, async ctx => {
    await ctx.answerCbQuery();
    const suffix = ctx.match[1] ? `:${ctx.match[1]}` : '';
    const text = [
      '🆓 <b>Bepul</b>',
      '• Kanallarga obuna bo‘lish shart',
      `• Kuniga ${FREE_DAILY_LIMIT} ta kino`,
      '',
      '⭐ <b>Premium</b>',
      '• Kanallarga obunasiz',
      '• Cheksiz kino'
    ].join('\n');
    return ctx.reply(text, {
      parse_mode: 'HTML',
      ...Markup.inlineKeyboard([[
        Markup.button.callback('🆓 Bepul', 'subscription:free' + suffix),
        Markup.button.callback('⭐ Premium', 'home:premium')
      ]])
    });
  });

  bot.action(/^subscription:free(?::(\d{1,8}))?$/, async ctx => {
    await ctx.answerCbQuery();
    if (await subscribed(ctx)) {
      await completePendingReferral(ctx);
      return proceed(ctx, ctx.match[1]);
    }
    return showChannels(ctx, ctx.match[1]);
  });
};
