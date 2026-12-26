// Admin katalogi: nashr qilish, kanal diagnostikasi va kontentni arxivlash.
module.exports = function registerAdminCatalogHandlers({ bot, pool, config, Markup, isAdmin, contentByCode, publishCatalog }) {
// Admin: kontentni xavfsiz o'chirish (bazada archived holatiga o'tkaziladi).
bot.command('delete',async ctx=>{
  if (!isAdmin(ctx)) return ctx.reply('Ruxsat yo‘q.');
  const code=(ctx.message.text.split(/\s+/)[1] || '').trim();
  if (!/^\d{1,8}$/.test(code)) return ctx.reply('Foydalanish: /delete KINO_KODI');
  const result=await pool.query(
    "SELECT id,title,code,type FROM contents WHERE code=$1 AND status='active'",
    [code]
  );
  if (!result.rowCount) return ctx.reply('Faol kino yoki serial bu kodi bilan topilmadi.');
  const item=result.rows[0];
  return ctx.reply(
    `⚠️ O‘chirishni tasdiqlang:\n\n${item.type==='series'?'📺':'🎬'} ${item.title}\n🔢 Kod: ${item.code}\n\nKontent foydalanuvchilarga ko‘rinmaydi va katalog postidan olib tashlanadi. Shaxsiy arxivdagi video fayllar saqlanadi.`,
    Markup.inlineKeyboard([
      [Markup.button.callback('🗑 Ha, o‘chirilsin',`deleteconfirm:${item.id}`)],
      [Markup.button.callback('Bekor qilish','deletecancel')]
    ])
  );
});
bot.action(/^deleteconfirm:(\d+)$/,async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  await ctx.answerCbQuery();
  const result=await pool.query(
    "UPDATE contents SET status='archived',updated_at=NOW() WHERE id=$1 AND status='active' RETURNING id,title,code,public_chat_id,public_message_id",
    [Number(ctx.match[1])]
  );
  if (!result.rowCount) {
    await ctx.editMessageText('Bu kontent allaqachon o‘chirilgan yoki topilmadi.');
    return;
  }
  const item=result.rows[0];
  let catalogNote='Katalog posti yo‘q yoki sozlanmagan.';
  const chatId=item.public_chat_id || config.catalogChannelId;
  if (chatId && item.public_message_id) {
    try {
      await ctx.telegram.deleteMessage(chatId,Number(item.public_message_id));
      catalogNote='Katalog postidan olib tashlandi.';
    } catch(error) {
      console.error('Catalog post delete failed:',error);
      catalogNote='Katalog postini avtomatik o‘chirish imkoni bo‘lmadi; kanal admini qo‘lda olib tashlashi kerak.';
    }
  }
  await ctx.editMessageText(
    `✅ Kontent o‘chirildi: ${item.title} (${item.code}).\n${catalogNote}\n🔒 Shaxsiy arxivdagi video fayllar saqlanib qoldi.`
  );
});
bot.action('deletecancel',async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  await ctx.answerCbQuery('Bekor qilindi');
  return ctx.editMessageText('O‘chirish bekor qilindi.');
});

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

async function channelDiagnostics() {
  const checks = [
    ['Arxiv kanali', config.archiveChannelId, true],
    ['Katalog kanali', config.catalogChannelId, false],
    ['Obuna kanali', config.subscriptionChannelId, false]
  ];
  const lines = [];
  for (const [label, chatId, mustBeAdmin] of checks) {
    if (!chatId) {
      lines.push(label === 'Arxiv kanali' ? `❌ ${label}: ID sozlanmagan` : `ℹ️ ${label}: sozlanmagan (ixtiyoriy)`);
      continue;
    }
    try {
      const chat = await bot.telegram.getChat(chatId);
      const member = await bot.telegram.getChatMember(chatId, bot.botInfo.id);
      const admin = ['creator', 'administrator'].includes(member.status);
      const canPost = member.status === 'creator' || (member.status === 'administrator' && member.can_post_messages !== false);
      const ok = mustBeAdmin ? admin : (label === 'Katalog kanali' ? canPost : admin);
      lines.push(`${ok ? '✅' : '❌'} ${label}: ${chat.title || chat.username || chatId} — ${member.status}${mustBeAdmin && !admin ? ' (bot admin emas)' : ''}`);
    } catch (error) {
      lines.push(`❌ ${label}: tekshirib bo‘lmadi — ${error.description || error.message}`);
    }
  }
  return lines.join('\n');
}

bot.command('checkchannels',async ctx=>{
  if (!isAdmin(ctx)) return ctx.reply('Ruxsat yo‘q.');
  return ctx.reply('🔎 Kanal sozlamalari:\n' + await channelDiagnostics());
});


bot.command('checkchannels',async ctx=>{
  if (!isAdmin(ctx)) return ctx.reply('Ruxsat yo‘q.');
  return ctx.reply('🔎 Kanal sozlamalari:\n' + await channelDiagnostics());
});
  return { channelDiagnostics };
};
