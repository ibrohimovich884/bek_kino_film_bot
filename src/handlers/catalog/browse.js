// Kategoriyalar, yangi, mashhur va yuqori baholangan kontent.
module.exports = function registerCatalogBrowseHandlers({ bot, pool, checkSubscription, Markup, homeKeyboard }) {
  const showCategories = async (ctx, fallbackKeyboard=false) => {
    const r=await pool.query(`SELECT cat.id,cat.name FROM categories cat
      JOIN content_categories cc ON cc.category_id=cat.id
      JOIN contents c ON c.id=cc.content_id
      WHERE c.status='active' AND EXISTS (SELECT 1 FROM media_variants m JOIN content_units u ON u.id=m.content_unit_id WHERE u.content_id=c.id AND m.status='available')
      GROUP BY cat.id,cat.name ORDER BY cat.name`);
    if (!r.rowCount) return ctx.reply('Kategoriyalar hali yo‘q.',...(fallbackKeyboard?[homeKeyboard()]:[]));
    return ctx.reply('📂 Kategoriyani tanlang:',Markup.inlineKeyboard([
      ...r.rows.map(c=>[Markup.button.callback(c.name,`category:${c.id}`)]),
      [Markup.button.callback('🏠 Bosh menyu','home')]
    ]));
  };
  const showNew = async ctx => {
    const r=await pool.query("SELECT c.id,c.title,c.code FROM contents c WHERE c.status='active' AND EXISTS (SELECT 1 FROM media_variants m JOIN content_units u ON u.id=m.content_unit_id WHERE u.content_id=c.id AND m.status='available') ORDER BY c.created_at DESC LIMIT 10");
    if (!r.rowCount) return ctx.reply('Hozircha kontent yo‘q.',homeKeyboard());
    const movieRows=[];
    for (let i=0;i<r.rows.length;i+=2) movieRows.push(r.rows.slice(i,i+2).map(c=>Markup.button.callback(`${c.title} · ${c.code}`,`content:${c.id}`)));
    return ctx.reply('🆕 Yangi qo‘shilganlar · oxirgi 10 ta:',Markup.inlineKeyboard([...movieRows,[Markup.button.callback('🏠 Bosh menyu','home')]]));
  };
  bot.command('categories',async ctx=>{ if (!(await checkSubscription(ctx))) return; return showCategories(ctx); });
  bot.command('new',async ctx=>{ if (!(await checkSubscription(ctx))) return; return showNew(ctx); });
  bot.action('home:categories',async ctx=>{ await ctx.answerCbQuery(); if (!(await checkSubscription(ctx))) return; return showCategories(ctx,true); });
  bot.action('home:new',async ctx=>{ await ctx.answerCbQuery(); if (!(await checkSubscription(ctx))) return; return showNew(ctx); });
  bot.action('home:popular',async ctx=>{
    await ctx.answerCbQuery(); if (!(await checkSubscription(ctx))) return;
    const r=await pool.query(`SELECT c.id,c.title,c.code,COALESCE(SUM(v.view_count),0)::int AS views
      FROM contents c LEFT JOIN content_views v ON v.content_id=c.id
      WHERE c.status='active' AND EXISTS (SELECT 1 FROM media_variants m JOIN content_units u ON u.id=m.content_unit_id WHERE u.content_id=c.id AND m.status='available') GROUP BY c.id ORDER BY views DESC,c.created_at DESC LIMIT 10`);
    if (!r.rowCount) return ctx.reply('Hozircha mashhur kontent yo‘q.',homeKeyboard());
    const rows=r.rows.map(c=>[Markup.button.callback(`${c.title} · ${c.views} ▶️`,`content:${c.id}`)]);
    return ctx.reply('🔥 Eng ko‘p ko‘rilgan kinolar:',Markup.inlineKeyboard([...rows,[Markup.button.callback('🏠 Bosh menyu','home')]]));
  });
  bot.action('home:top',async ctx=>{
    await ctx.answerCbQuery(); if (!(await checkSubscription(ctx))) return;
    const r=await pool.query(`SELECT c.id,c.title,c.code,ROUND(AVG(cr.rating)::numeric,1) AS score,COUNT(cr.rating)::int AS votes
      FROM contents c JOIN content_ratings cr ON cr.content_id=c.id
      WHERE c.status='active' AND EXISTS (SELECT 1 FROM media_variants m JOIN content_units u ON u.id=m.content_unit_id WHERE u.content_id=c.id AND m.status='available') GROUP BY c.id HAVING COUNT(cr.rating)>0
      ORDER BY AVG(cr.rating) DESC,COUNT(cr.rating) DESC LIMIT 10`);
    if (!r.rowCount) return ctx.reply('Hali reyting berilgan kinolar yo‘q.',homeKeyboard());
    const rows=r.rows.map(c=>[Markup.button.callback(`${c.title} · ⭐ ${c.score}/5`,`content:${c.id}`)]);
    return ctx.reply('⭐ Eng yuqori baholangan kinolar:',Markup.inlineKeyboard([...rows,[Markup.button.callback('🏠 Bosh menyu','home')]]));
  });
};
