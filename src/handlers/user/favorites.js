// Foydalanuvchining sevimlilari va ko‘rish tarixi.
// SQL so‘rovlari keyingi bosqichda repository qatlamiga ko‘chiriladi.
module.exports = function registerFavoriteHandlers({ bot, pool, checkSubscription, Markup }) {
bot.action('home:favorites',async ctx=>{
  await ctx.answerCbQuery();
  if (!(await checkSubscription(ctx))) return;
  const r=await pool.query(
    `SELECT c.id,c.title,c.code FROM user_favorites f
     JOIN contents c ON c.id=f.content_id
     WHERE f.telegram_user_id=$1 AND c.status='active' AND EXISTS (SELECT 1 FROM media_variants m JOIN content_units u ON u.id=m.content_unit_id WHERE u.content_id=c.id AND m.status='available')
     ORDER BY f.created_at DESC LIMIT 50`,[ctx.from.id]);
  if (!r.rowCount) return ctx.editMessageText('❤️ Sevimlilar ro‘yxatingiz hozircha bo‘sh.',Markup.inlineKeyboard([[Markup.button.callback('🏠 Bosh menyu','home')]]));
  const rows=r.rows.map(c=>[Markup.button.callback(`${c.title} · ${c.code}`,`content:${c.id}`)]);
  return ctx.reply('❤️ <b>Mening sevimlilarim</b>',{parse_mode:'HTML',...Markup.inlineKeyboard([...rows,[Markup.button.callback('🏠 Bosh menyu','home')]])});
});
bot.action('home:history',async ctx=>{
  await ctx.answerCbQuery();
  if (!(await checkSubscription(ctx))) return;
  const r=await pool.query(
    `SELECT c.id,c.title,c.code,h.last_viewed_at,h.view_count FROM user_watch_history h
     JOIN contents c ON c.id=h.content_id
     WHERE h.telegram_user_id=$1 AND c.status='active' AND EXISTS (SELECT 1 FROM media_variants m JOIN content_units u ON u.id=m.content_unit_id WHERE u.content_id=c.id AND m.status='available')
     ORDER BY h.last_viewed_at DESC LIMIT 30`,[ctx.from.id]);
  if (!r.rowCount) return ctx.editMessageText('🕘 Ko‘rish tarixingiz hozircha bo‘sh.',Markup.inlineKeyboard([[Markup.button.callback('🏠 Bosh menyu','home')]]));
  const rows=r.rows.map(c=>[Markup.button.callback(`${c.title} · ${c.code} · ${c.view_count}x`,`content:${c.id}`)]);
  return ctx.reply('🕘 <b>Ko‘rish tarixi</b>',{parse_mode:'HTML',...Markup.inlineKeyboard([...rows,[Markup.button.callback('🧹 Tarixni tozalash','history:clear')],[Markup.button.callback('🏠 Bosh menyu','home')]])});
});
bot.action('history:clear',async ctx=>{
  await ctx.answerCbQuery();
  await pool.query('DELETE FROM user_watch_history WHERE telegram_user_id=$1',[ctx.from.id]);
  return ctx.editMessageText('🧹 Ko‘rish tarixi tozalandi.');
});
bot.action(/^favorite:(\d+)$/,async ctx=>{
  if (!(await checkSubscription(ctx))) {
    return ctx.answerCbQuery('Avval kanalga obuna bo‘ling.',{show_alert:true});
  }
  const contentId=Number(ctx.match[1]);
  const removed=await pool.query(
    'DELETE FROM user_favorites WHERE telegram_user_id=$1 AND content_id=$2 RETURNING 1',
    [ctx.from.id,contentId]
  );
  if (removed.rowCount) return ctx.answerCbQuery('Sevimlilardan olib tashlandi.');

  const added=await pool.query(
    'INSERT INTO user_favorites (telegram_user_id,content_id) SELECT $1,$2 WHERE EXISTS (SELECT 1 FROM contents WHERE id=$2) ON CONFLICT DO NOTHING RETURNING 1',
    [ctx.from.id,contentId]
  );
  if (!added.rowCount) return ctx.answerCbQuery('Kino topilmadi yoki allaqachon saqlangan.');
  return ctx.answerCbQuery('❤️ Sevimlilarga qo‘shildi.');
});
};
