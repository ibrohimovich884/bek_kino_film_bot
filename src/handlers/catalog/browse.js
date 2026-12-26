// Kategoriyalar, yangi, mashhur va yuqori baholangan kontent.
module.exports = function registerCatalogBrowseHandlers({ bot, contentRepository, checkSubscription, Markup, homeKeyboard }) {
  const showCategories = async (ctx, fallbackKeyboard=false) => {
    const rows=await contentRepository.listCategoriesWithAvailableContent();
    if (!rows.length) return ctx.reply('Kategoriyalar hali yo‘q.',...(fallbackKeyboard?[homeKeyboard()]:[]));
    return ctx.reply('📂 Kategoriyani tanlang:',Markup.inlineKeyboard([
      ...rows.map(c=>[Markup.button.callback(c.name,`category:${c.id}`)]),
      [Markup.button.callback('🏠 Bosh menyu','home')]
    ]));
  };
  const showNew = async ctx => {
    const rows=await contentRepository.listNewestAvailable();
    if (!rows.length) return ctx.reply('Hozircha kontent yo‘q.',homeKeyboard());
    const movieRows=[];
    for (let i=0;i<rows.length;i+=2) movieRows.push(rows.slice(i,i+2).map(c=>Markup.button.callback(`${c.title} · ${c.code}`,`content:${c.id}`)));
    return ctx.reply('🆕 Yangi qo‘shilganlar · oxirgi 10 ta:',Markup.inlineKeyboard([...movieRows,[Markup.button.callback('🏠 Bosh menyu','home')]]));
  };
  bot.command('categories',async ctx=>{ if (!(await checkSubscription(ctx))) return; return showCategories(ctx); });
  bot.command('new',async ctx=>{ if (!(await checkSubscription(ctx))) return; return showNew(ctx); });
  bot.action('home:categories',async ctx=>{ await ctx.answerCbQuery(); if (!(await checkSubscription(ctx))) return; return showCategories(ctx,true); });
  bot.action('home:new',async ctx=>{ await ctx.answerCbQuery(); if (!(await checkSubscription(ctx))) return; return showNew(ctx); });
  bot.action('home:popular',async ctx=>{
    await ctx.answerCbQuery(); if (!(await checkSubscription(ctx))) return;
    const rows=await contentRepository.listPopularAvailable();
    if (!rows.length) return ctx.reply('Hozircha mashhur kontent yo‘q.',homeKeyboard());
    const buttons=rows.map(c=>[Markup.button.callback(`${c.title} · ${c.views} ▶️`,`content:${c.id}`)]);
    return ctx.reply('🔥 Eng ko‘p ko‘rilgan kinolar:',Markup.inlineKeyboard([...buttons,[Markup.button.callback('🏠 Bosh menyu','home')]]));
  });
  bot.action('home:top',async ctx=>{
    await ctx.answerCbQuery(); if (!(await checkSubscription(ctx))) return;
    const rows=await contentRepository.listTopRatedAvailable();
    if (!rows.length) return ctx.reply('Hali reyting berilgan kinolar yo‘q.',homeKeyboard());
    const buttons=rows.map(c=>[Markup.button.callback(`${c.title} · ⭐ ${c.score}/5`,`content:${c.id}`)]);
    return ctx.reply('⭐ Eng yuqori baholangan kinolar:',Markup.inlineKeyboard([...buttons,[Markup.button.callback('🏠 Bosh menyu','home')]]));
  });
};
