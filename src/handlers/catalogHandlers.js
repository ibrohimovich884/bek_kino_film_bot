function registerCatalogHandlers({ bot, isAdmin, publishCatalog, contentByCode }) {
bot.action(/^catalogchoice:(update|replace|add):(\d+)$/,async ctx=>{
  if(!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  const mode=ctx.match[1],contentId=Number(ctx.match[2]);
  await ctx.answerCbQuery('Katalog post tayyorlanmoqda...');
  try {
    const result=await publishCatalog(contentId,{
      replaceExisting:mode==='replace',
      keepExisting:mode==='add'
    });
    if(!result.published) return ctx.editMessageText('⚠️ Katalog post qilinmadi: '+result.reason);
    const messages={
      update:'✅ Katalogdagi mavjud post yangilandi.',
      replace:'✅ Eski “TEZ KUNDA” posti o‘chirildi va kino yangidan joylandi.',
      add:'✅ Eski post saqlandi, yangi post alohida joylandi.'
    };
    return ctx.editMessageText(messages[mode]);
  } catch(error) {
    console.error('Catalog choice action failed:',error);
    return ctx.editMessageText('❌ Katalog postini joylashda xatolik: '+(error.description||error.message));
  }
});

bot.command('findtitle',async ctx=>{
  if (!isAdmin(ctx)) return ctx.reply('Bu buyruq faqat admin uchun.');
  return ctx.reply('Nom bo‘yicha qidiruv o‘chirildi. Kino faqat 1–8 xonali kod orqali topiladi.');
});

bot.command('publish',async ctx=>{
  if (!isAdmin(ctx)) return ctx.reply('Ruxsat yo‘q.');
  const code=(ctx.message.text.split(/\s+/)[1] || '').trim();
  if (!code) return ctx.reply('Foydalanish: /publish KONTENT_KODI');
  const c=await contentByCode(code);
  if (!c) return ctx.reply('Bunday kontent kodi topilmadi.');
  try {
    const result=await publishCatalog(c.id);
    if (result.published) return ctx.reply('✅ Katalog kanalidagi post yangilandi.');
    return ctx.reply('⚠️ Katalog post qilinmadi: '+result.reason);
  } catch(e) {
    console.error('Manual catalog publish failed:',e);
    return ctx.reply('Katalog kanaliga yuborishda xatolik: '+(e.description || e.message));
  }
});
// Video qo'shishning yagona tavsiya etilgan yo'li: /upload.
}

module.exports = { registerCatalogHandlers };
