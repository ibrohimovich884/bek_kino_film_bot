// Foydalanuvchi kontentni baholashi.
module.exports = function registerRatingHandlers({ bot, pool, checkSubscription, escapeHtml }) {
bot.action(/^rate:(\d+):(\d+)$/,async ctx=>{
  if (!(await checkSubscription(ctx))) return;
  const contentId=Number(ctx.match[1]), score=Number(ctx.match[2]);
  if (score<1 || score>5) return ctx.answerCbQuery('Baho 1 dan 5 gacha bo‘lishi kerak.',{show_alert:true});
  await pool.query(
    `INSERT INTO content_ratings (content_id,telegram_user_id,rating)
     VALUES ($1,$2,$3)
     ON CONFLICT (content_id,telegram_user_id) DO UPDATE SET rating=EXCLUDED.rating,updated_at=NOW()`,
    [contentId,ctx.from.id,score]
  );
  await ctx.answerCbQuery('⭐ Bahoyingiz saqlandi: '+score+'/5');
  const [item,summary]=await Promise.all([
    pool.query("SELECT title FROM contents WHERE id=$1 AND status='active'",[contentId]),
    pool.query('SELECT ROUND(AVG(rating)::numeric,1) AS average,COUNT(*)::int AS count FROM content_ratings WHERE content_id=$1',[contentId])
  ]);
  if (!item.rowCount) return;
  const average=summary.rows[0].average;
  const count=summary.rows[0].count;
  // Baholash xabarini shu zahoti yakuniy holatga almashtiramiz:
  // tugmalar yo‘qoladi va alohida baholash oynasi ochiq qolmaydi.
  return ctx.editMessageText(
    `✅ <b>Bahoyingiz qabul qilindi!</b>\\n\\n🎬 ${escapeHtml(item.rows[0].title)}\\n⭐ Sizning bahoyingiz: <b>${score}/5</b>\\n📊 BEK reytingi: ${average}/5 (${count} ta baho)`,
    { parse_mode: 'HTML' }
  );
});
};
