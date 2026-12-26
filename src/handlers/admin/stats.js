// Admin statistikasi va to‘liq yuklangan kinolar ro‘yxati.
module.exports = function registerAdminStatsHandlers({ bot, pool, Markup, isAdmin, escapeHtml }) {
bot.action('admin:stats',async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Avval /admin orqali kiring.',{show_alert:true});
  await ctx.answerCbQuery();
  return sendStats(ctx);
});

async function sendStats(ctx) {
  if (!isAdmin(ctx)) return ctx.reply('Ruxsat yo‘q.');
  const q=await Promise.all([
    pool.query("SELECT COUNT(*)::int n FROM media_variants WHERE status='available'"),
    pool.query("SELECT COUNT(*)::int n FROM contents WHERE type='movie'"),
    pool.query("SELECT COUNT(*)::int n FROM contents WHERE type='series'"),
    pool.query("SELECT COUNT(*)::int n FROM media_variants WHERE status IN ('draft','awaiting_video','error')"),
    pool.query('SELECT COUNT(*)::int n FROM users'),
    pool.query("SELECT COUNT(*)::int n,COALESCE(SUM(start_count),0)::int total FROM users WHERE started_at IS NOT NULL"),
    pool.query('SELECT COUNT(DISTINCT telegram_user_id)::int n,COALESCE(SUM(view_count),0)::int total FROM content_views'),
    pool.query("SELECT c.title,c.code,COUNT(DISTINCT v.telegram_user_id)::int AS viewers, COALESCE(SUM(v.view_count),0)::int AS plays FROM contents c JOIN content_views v ON v.content_id=c.id WHERE c.status='active' GROUP BY c.id ORDER BY viewers DESC,plays DESC LIMIT 10"),
    pool.query('SELECT COUNT(*)::int n FROM user_favorites'),
    pool.query(`WITH unit_flags AS (
      SELECT u.id,u.content_id,
        BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality))='720p') AS has_uzbek_720,
        BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek') AS has_uzbek,
        BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language)) IN ('english','ingliz','inglizcha')) AS has_english,
        BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language)) IN ('russian','rus','ruscha')) AS has_russian,
        BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality)) IN ('480p','360p')) AS has_lower
      FROM content_units u LEFT JOIN media_variants m ON m.content_unit_id=u.id
      WHERE u.unit_type IN ('movie_main','movie_part')
      GROUP BY u.id,u.content_id
    ), movie_flags AS (
      SELECT c.id,
        BOOL_AND(COALESCE(f.has_uzbek_720,FALSE)
          AND COALESCE(f.has_uzbek,FALSE)
          AND COALESCE(f.has_english,FALSE)
          AND COALESCE(f.has_russian,FALSE)
          AND COALESCE(f.has_lower,FALSE)) AS complete
      FROM contents c JOIN unit_flags f ON f.content_id=c.id
      WHERE c.status='active' AND c.type='movie'
      GROUP BY c.id
    )
    SELECT COUNT(*)::int n FROM movie_flags WHERE complete=TRUE`)
  ]);
  const top=q[7].rows.length ? q[7].rows.map((x,i)=>(i+1)+'. '+escapeHtml(x.title)+' · '+escapeHtml(x.code)+' — '+x.viewers+' odam / '+x.plays+' marta').join('\n') : 'Hozircha ko‘rishlar yo‘q.';
  await ctx.reply(
    '📊 <b>BEK KINO STATISTIKASI</b>\n\n'+
    '🎞 <b>Barcha yuklangan videolar:</b> '+q[0].rows[0].n+' ta\n'+
    '🎬 <b>Kinolar soni:</b> '+q[1].rows[0].n+' ta\n'+
    '📺 Seriallar soni: '+q[2].rows[0].n+' ta\n'+
    '✅ Talabga mos to‘liq yuklangan kinolar: '+q[9].rows[0].n+' ta\n'
    +'⏳ Yuklanmagan / xatoli video variantlari: '+q[3].rows[0].n+' ta\n\n'+
    '👥 Bazadagi foydalanuvchilar: '+q[4].rows[0].n+'\n'+
    '🆕 /start bosgan noyob odamlar: '+q[5].rows[0].n+'\n'+
    '🔁 Jami /start bosishlar: '+q[5].rows[0].total+'\n\n'+
    '❤️ Sevimlilarga qo‘shilganlar: '+q[8].rows[0].n+'\n'+
    '👥 Video olgan noyob foydalanuvchilar: '+q[6].rows[0].n+'\n'+
    '▶️ Jami video yuborishlar: '+q[6].rows[0].total+'\n\n'+
    '<b>🔥 TOP 10 ENG KO‘P KO‘RILGAN</b>\n'+top,
    {parse_mode:'HTML',...Markup.inlineKeyboard([
      [Markup.button.callback('📋 To‘liq yuklanganlar ro‘yxati','stats:complete:0')],
      [Markup.button.callback('🔄 Statistikani yangilash','admin:stats')],
      [Markup.button.callback('⬅️ Admin menyusi','admin:commands')]
    ])}
  );
}

async function showCompleteUploads(ctx,page=0) {
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q.',{show_alert:true});
  const pageSize=15,offset=Math.max(0,page)*pageSize;
  const cte = `WITH unit_flags AS (
    SELECT u.id,u.content_id,
      BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality))='720p') AS has_uzbek_720,
      BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek') AS has_uzbek,
      BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language)) IN ('english','ingliz','inglizcha')) AS has_english,
      BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language)) IN ('russian','rus','ruscha')) AS has_russian,
      BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality)) IN ('480p','360p')) AS has_lower
    FROM content_units u LEFT JOIN media_variants m ON m.content_unit_id=u.id
    WHERE u.unit_type IN ('movie_main','movie_part')
    GROUP BY u.id,u.content_id
  ), movie_flags AS (
    SELECT c.id,c.title,c.code,
      BOOL_AND(COALESCE(f.has_uzbek_720,FALSE)
        AND COALESCE(f.has_uzbek,FALSE)
        AND COALESCE(f.has_english,FALSE)
        AND COALESCE(f.has_russian,FALSE)
        AND COALESCE(f.has_lower,FALSE)) AS complete,
      COUNT(f.id)::int AS unit_count
    FROM contents c JOIN unit_flags f ON f.content_id=c.id
    WHERE c.status='active' AND c.type='movie'
    GROUP BY c.id,c.title,c.code
  )`;
  const [items,total]=await Promise.all([
    pool.query(cte+` SELECT c.id,c.title,c.code,c.unit_count,
      (SELECT COUNT(*)::int FROM media_variants m JOIN content_units u ON u.id=m.content_unit_id WHERE u.content_id=c.id AND m.status='available') AS video_count
      FROM movie_flags c WHERE c.complete=TRUE ORDER BY c.title LIMIT $1 OFFSET $2`,[pageSize,offset]),
    pool.query(cte+' SELECT COUNT(*)::int AS total FROM movie_flags WHERE complete=TRUE')
  ]);
  const count=Number(total.rows[0].total),pages=Math.max(1,Math.ceil(count/pageSize));
  if(!items.rowCount) {
    await ctx.answerCbQuery();
    return ctx.reply('📋 Hozircha barcha talablarga javob beradigan to‘liq yuklangan kino yo‘q.',Markup.inlineKeyboard([[Markup.button.callback('🔄 Statistikaga qaytish','admin:stats')],[Markup.button.callback('⬅️ Admin menyusi','admin:commands')]]));
  }
  const lines=items.rows.map((x,i)=>(offset+i+1)+'. '+'🎬 '+escapeHtml(x.title)+' · <code>'+escapeHtml(x.code)+'</code>\n   📂 '+x.unit_count+' qism · 🎞 '+x.video_count+' ta video').join('\n\n');
  const nav=[];
  if(page>0) nav.push(Markup.button.callback('⬅️ Oldingi',`stats:complete:${page-1}`));
  if((page+1)*pageSize<count) nav.push(Markup.button.callback('Keyingi ➡️',`stats:complete:${page+1}`));
  const rows=[]; if(nav.length) rows.push(nav);
  rows.push([Markup.button.callback('🔄 Statistikaga qaytish','admin:stats')],[Markup.button.callback('⬅️ Admin menyusi','admin:commands')]);
  await ctx.answerCbQuery();
  return ctx.reply('📋 <b>TO‘LIQ YUKLANGAN KINOLAR</b>\nJami: '+count+' ta · '+(page+1)+'/'+pages+'-sahifa\n\n'+lines,{parse_mode:'HTML',...Markup.inlineKeyboard(rows)});
}
bot.action(/^stats:complete:(\d+)$/,async ctx=>showCompleteUploads(ctx,Number(ctx.match[1])));
bot.command('stats',sendStats);


  return { sendStats, showCompleteUploads };
};
