// Foydalanuvchi kontentni baholashi.
module.exports = function registerRatingHandlers({ bot, ratingRepository, checkSubscription, escapeHtml }) {
bot.action(/^rate:(\d+):(\d+)$/,async ctx=>{
  if (!(await checkSubscription(ctx))) return;
  const contentId=Number(ctx.match[1]), score=Number(ctx.match[2]);
  if (score<1 || score>5) return ctx.answerCbQuery('Baho 1 dan 5 gacha bo‘lishi kerak.',{show_alert:true});
  await ratingRepository.saveRating(contentId,ctx.from.id,score);
  await ctx.answerCbQuery('⭐ Bahoyingiz saqlandi: '+score+'/5');
  const [item,summary]=await Promise.all([
    ratingRepository.getActiveContentTitle(contentId),
    ratingRepository.getSummary(contentId)
  ]);
  if (!item) return;
  // Rasmli kino kartasida matnni tahrirlab bo'lmaydi; yuqoridagi bildirishnoma yetarli.
  if (ctx.callbackQuery.message?.photo) return;
  const average=summary.average;
  const count=summary.count;
  return ctx.editMessageText(
    `✅ <b>Bahoyingiz qabul qilindi!</b>\n\n🎬 ${escapeHtml(item.title)}\n⭐ Sizning bahoyingiz: <b>${score}/5</b>\n📊 BEK reytingi: ${average}/5 (${count} ta baho)`,
    { parse_mode: 'HTML' }
  );
});
};
