// Tanlangan video variantini foydalanuvchiga yuborish.
module.exports = function registerContentVideoHandlers({ bot, checkSubscription, sendVariant }) {
  bot.action(/^variant:(\\d+)$/,async ctx=>{
    await ctx.answerCbQuery();
    if (!(await checkSubscription(ctx))) return;
    return sendVariant(ctx,Number(ctx.match[1]));
  });
};
