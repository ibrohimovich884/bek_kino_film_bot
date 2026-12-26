// Kontent kartasi, kategoriya natijalari, qismlar va epizodlar.
module.exports = function registerContentDetailsHandlers({ bot, contentRepository, checkSubscription, Markup, search, catalogNotFound, showVariants, showContent }) {
  bot.action(/^units:(\d+):(\d+)$/,async ctx=>{
    await ctx.answerCbQuery(); if (!(await checkSubscription(ctx))) return;
    const found=await contentRepository.findCodeById(ctx.match[1]);
    const content=found && await contentRepository.findByCode(found.code);
    if (!content) return catalogNotFound(ctx);
    return showContent(ctx,content,{page:Number(ctx.match[2]),keyboardOnly:true});
  });
  bot.action(/^content:(\d+)$/,async ctx=>{
    await ctx.answerCbQuery(); if (!(await checkSubscription(ctx))) return;
    const content=await contentRepository.findCodeById(ctx.match[1]);
    if (!content) return catalogNotFound(ctx);
    return search(ctx,content.code);
  });
  bot.action(/^category:(\d+)(?::(\d+))?$/,async ctx=>{
    await ctx.answerCbQuery(); if (!(await checkSubscription(ctx))) return;
    const id=ctx.match[1], page=Number(ctx.match[2] || 0), size=20;
    // Keyingi sahifa borligini bilish uchun bitta ortiq qator olinadi.
    const found=await contentRepository.listActiveByCategory(id,{limit:size+1,offset:page*size});
    if (!found.length) return ctx.reply('Bu kategoriyada kontent yo‘q.');
    const nav=[];
    if (page>0) nav.push(Markup.button.callback('⬅️ Oldingi',`category:${id}:${page-1}`));
    if (found.length>size) nav.push(Markup.button.callback('Keyingi ➡️',`category:${id}:${page+1}`));
    const keyboard=Markup.inlineKeyboard([
      ...found.slice(0,size).map(c=>[Markup.button.callback(`${c.title} · ${c.code}`,`content:${c.id}`)]),
      ...(nav.length ? [nav] : []),
      [Markup.button.callback('⬅️ Kategoriyalar','home:categories')],
      [Markup.button.callback('🏠 Bosh menyu','home')]
    ]);
    if (ctx.match[2]!==undefined) return ctx.editMessageReplyMarkup(keyboard.reply_markup);
    return ctx.reply('Natijalar:',keyboard);
  });
  bot.action(/^unit:(\d+)$/,async ctx=>{
    await ctx.answerCbQuery(); if (!(await checkSubscription(ctx))) return;
    const unit=await contentRepository.findActiveUnit(ctx.match[1]);
    if (!unit) return catalogNotFound(ctx);
    return showVariants(ctx,Number(ctx.match[1]),unit.content_id);
  });
};
