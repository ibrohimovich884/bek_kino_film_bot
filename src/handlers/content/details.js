// Kontent kartasi, kategoriya natijalari, qismlar va epizodlar.
module.exports = function registerContentDetailsHandlers({ bot, pool, checkSubscription, Markup, search, catalogNotFound, showVariants }) {
  bot.action(/^content:(\\d+)$/,async ctx=>{
    await ctx.answerCbQuery(); if (!(await checkSubscription(ctx))) return;
    const r=await pool.query('SELECT code FROM contents WHERE id=$1',[ctx.match[1]]);
    if (!r.rowCount) return catalogNotFound(ctx);
    return search(ctx,r.rows[0].code);
  });
  bot.action(/^category:(\\d+)$/,async ctx=>{
    await ctx.answerCbQuery(); if (!(await checkSubscription(ctx))) return;
    const r=await pool.query(
      `SELECT c.id,c.title,c.code FROM contents c JOIN content_categories cc ON cc.content_id=c.id
       WHERE cc.category_id=$1 AND c.status='active' AND EXISTS (SELECT 1 FROM media_variants m JOIN content_units u ON u.id=m.content_unit_id WHERE u.content_id=c.id AND m.status='available') ORDER BY c.title LIMIT 30`,[ctx.match[1]]);
    if (!r.rowCount) return ctx.reply('Bu kategoriyada kontent yo‘q.');
    return ctx.reply('Natijalar:',Markup.inlineKeyboard([
      ...r.rows.map(c=>[Markup.button.callback(`${c.title} · ${c.code}`,`content:${c.id}`)]),
      [Markup.button.callback('⬅️ Kategoriyalar','home:categories')],
      [Markup.button.callback('🏠 Bosh menyu','home')]
    ]));
  });
  bot.action(/^unit:(\\d+)$/,async ctx=>{
    await ctx.answerCbQuery(); if (!(await checkSubscription(ctx))) return;
    const unit=await pool.query("SELECT u.content_id FROM content_units u JOIN contents c ON c.id=u.content_id WHERE u.id=$1 AND c.status='active'",[ctx.match[1]]);
    if (!unit.rowCount) return catalogNotFound(ctx);
    return showVariants(ctx,Number(ctx.match[1]),unit.rows[0].content_id);
  });
};
