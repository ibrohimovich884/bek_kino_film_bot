// Admin statistikasi va to‘liq yuklangan kinolar ro‘yxati.
module.exports = function registerAdminStatsHandlers({ bot, adminStatsRepository, Markup, isAdmin, escapeHtml }) {
bot.action('admin:stats',async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Avval /admin orqali kiring.',{show_alert:true});
  await ctx.answerCbQuery();
  return sendStats(ctx);
});

async function sendStats(ctx) {
  if (!isAdmin(ctx)) return ctx.reply('Ruxsat yo‘q.');
  const q=await adminStatsRepository.getOverview();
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
  const { items, total: count } = await adminStatsRepository.listCompleteMovies(pageSize,offset);
  const pages=Math.max(1,Math.ceil(count/pageSize));
  if(!items.length) {
    await ctx.answerCbQuery();
    return ctx.reply('📋 Hozircha barcha talablarga javob beradigan to‘liq yuklangan kino yo‘q.',Markup.inlineKeyboard([[Markup.button.callback('🔄 Statistikaga qaytish','admin:stats')],[Markup.button.callback('⬅️ Admin menyusi','admin:commands')]]));
  }
  const lines=items.map((x,i)=>(offset+i+1)+'. '+'🎬 '+escapeHtml(x.title)+' · <code>'+escapeHtml(x.code)+'</code>\n   📂 '+x.unit_count+' qism · 🎞 '+x.video_count+' ta video').join('\n\n');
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
