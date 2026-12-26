// Foydalanuvchining sevimlilari va ko‘rish tarixi.
module.exports = function registerFavoriteHandlers({ bot, favoriteRepository, historyRepository, checkSubscription, Markup }) {
bot.action('home:favorites',async ctx=>{
  await ctx.answerCbQuery();
  if (!(await checkSubscription(ctx))) return;
  const rows=await favoriteRepository.listByUser(ctx.from.id);
  if (!rows.length) return ctx.editMessageText('❤️ Sevimlilar ro‘yxatingiz hozircha bo‘sh.',Markup.inlineKeyboard([[Markup.button.callback('🏠 Bosh menyu','home')]]));
  const buttons=rows.map(c=>[Markup.button.callback(`${c.title} · ${c.code}`,`content:${c.id}`)]);
  return ctx.reply('❤️ <b>Mening sevimlilarim</b>',{parse_mode:'HTML',...Markup.inlineKeyboard([...buttons,[Markup.button.callback('🏠 Bosh menyu','home')]])});
});
bot.action('home:history',async ctx=>{
  await ctx.answerCbQuery();
  if (!(await checkSubscription(ctx))) return;
  const rows=await historyRepository.listByUser(ctx.from.id);
  if (!rows.length) return ctx.editMessageText('🕘 Ko‘rish tarixingiz hozircha bo‘sh.',Markup.inlineKeyboard([[Markup.button.callback('🏠 Bosh menyu','home')]]));
  const buttons=rows.map(c=>[Markup.button.callback(`${c.title} · ${c.code} · ${c.view_count}x`,`content:${c.id}`)]);
  return ctx.reply('🕘 <b>Ko‘rish tarixi</b>',{parse_mode:'HTML',...Markup.inlineKeyboard([...buttons,[Markup.button.callback('🧹 Tarixni tozalash','history:clear')],[Markup.button.callback('🏠 Bosh menyu','home')]])});
});
bot.action('history:clear',async ctx=>{
  await ctx.answerCbQuery();
  await historyRepository.clearByUser(ctx.from.id);
  return ctx.editMessageText('🧹 Ko‘rish tarixi tozalandi.');
});
bot.action(/^favorite:(\d+)$/,async ctx=>{
  if (!(await checkSubscription(ctx))) {
    return ctx.answerCbQuery('Avval kanalga obuna bo‘ling.',{show_alert:true});
  }
  const contentId=Number(ctx.match[1]);
  if (await favoriteRepository.remove(contentId,ctx.from.id)) {
    return ctx.answerCbQuery('Sevimlilardan olib tashlandi.');
  }
  const added=await favoriteRepository.addIfContentExists(contentId,ctx.from.id);
  if (!added) return ctx.answerCbQuery('Kino topilmadi yoki allaqachon saqlangan.');
  return ctx.answerCbQuery('❤️ Sevimlilarga qo‘shildi.');
});
};
