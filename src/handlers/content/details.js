// Kontent kartasi, kategoriya natijalari, qismlar va epizodlar.
module.exports = function registerContentDetailsHandlers({ bot, contentRepository, checkSubscription, Markup, search, catalogNotFound, showVariants }) {
  bot.action(/^content:(\d+)$/,async ctx=>{
    await ctx.answerCbQuery(); if (!(await checkSubscription(ctx))) return;
    const content=await contentRepository.findCodeById(ctx.match[1]);
    if (!content) return catalogNotFound(ctx);
    return search(ctx,content.code);
  });
  bot.action(/^category:(\d+)$/,async ctx=>{
    await ctx.answerCbQuery(); if (!(await checkSubscription(ctx))) return;
    const rows=await contentRepository.listActiveByCategory(ctx.match[1]);
    if (!rows.length) return ctx.reply('Bu kategoriyada kontent yo‘q.');
    return ctx.reply('Natijalar:',Markup.inlineKeyboard([
      ...rows.map(c=>[Markup.button.callback(`${c.title} · ${c.code}`,`content:${c.id}`)]),
      [Markup.button.callback('⬅️ Kategoriyalar','home:categories')],
      [Markup.button.callback('🏠 Bosh menyu','home')]
    ]));
  });
  bot.action(/^unit:(\d+)$/,async ctx=>{
    await ctx.answerCbQuery(); if (!(await checkSubscription(ctx))) return;
    const unit=await contentRepository.findActiveUnit(ctx.match[1]);
    if (!unit) return catalogNotFound(ctx);
    return showVariants(ctx,Number(ctx.match[1]),unit.content_id);
  });
};
