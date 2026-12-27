// Tanlangan video variantini foydalanuvchiga yuborish (bepul tarifda kunlik limit bilan).
const { FREE_DAILY_LIMIT } = require('../../services/premiumPlans');

module.exports = function registerContentVideoHandlers({ bot, checkSubscription, sendVariant, mediaRepository, premiumRepository, Markup, isAdmin }) {
  bot.action(/^variant:(\d+)$/,async ctx=>{
    await ctx.answerCbQuery();
    if (!(await checkSubscription(ctx))) return;
    const variantId=Number(ctx.match[1]);
    if (isAdmin(ctx) || await premiumRepository.getActiveUntil(ctx.from.id)) return sendVariant(ctx,variantId);
    const item=await mediaRepository.findAvailableForDelivery(variantId);
    if (!item) return sendVariant(ctx,variantId);
    const view=await premiumRepository.reserveDailyView(ctx.from.id,item.content_id,FREE_DAILY_LIMIT);
    if (!view.allowed) {
      return ctx.reply(
        `⏳ Bugungi bepul limit tugadi (kuniga ${FREE_DAILY_LIMIT} ta kino). Ertaga davom eting yoki Premium oling.`,
        Markup.inlineKeyboard([[Markup.button.callback('⭐ Premium olish','home:premium')]])
      );
    }
    let sent=false;
    try {
      sent=await sendVariant(ctx,variantId);
    } finally {
      // Video yetib bormasa, limit sarflanmaydi.
      if (!sent && view.reserved) await premiumRepository.releaseDailyView(ctx.from.id,item.content_id);
    }
  });
};
