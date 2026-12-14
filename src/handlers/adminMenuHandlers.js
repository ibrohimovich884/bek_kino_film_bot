function registerAdminMenuHandlers({
  bot, isAdmin, pool, Markup, adminMenuKeyboard, homeKeyboard, sendStats, showUploadContents
}) {
bot.action('admin:add',async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Avval /admin orqali kiring.',{show_alert:true});
  await ctx.answerCbQuery();
  await pool.query(
    "INSERT INTO admin_sessions (telegram_user_id,step,data) VALUES ($1,'type','{}') ON CONFLICT (telegram_user_id) DO UPDATE SET step='type',data='{}',updated_at=NOW()",
    [ctx.from.id]
  );
  return ctx.reply('Kontent turini tanlang:',Markup.inlineKeyboard([
    [Markup.button.callback('🎬 Film','addtype:movie')],
    [Markup.button.callback('📺 Serial','addtype:series')]
  ]));
});
bot.action('admin:upload',async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Avval /admin orqali kiring.',{show_alert:true});
  await ctx.answerCbQuery();
  await pool.query(
    "INSERT INTO admin_sessions (telegram_user_id,step,data) VALUES ($1,'upload_content','{}') ON CONFLICT (telegram_user_id) DO UPDATE SET step='upload_content',data='{}',updated_at=NOW()",
    [ctx.from.id]
  );
  return showUploadContents(ctx,0);
});
bot.action('admin:stats',async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Avval /admin orqali kiring.',{show_alert:true});
  await ctx.answerCbQuery();
  return sendStats(ctx);
});
bot.action('admin:commands',async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Avval /admin orqali kiring.',{show_alert:true});
  await ctx.answerCbQuery();
  return ctx.reply(
    `🧰 <b>ADMIN BUYRUQLARI</b>

🔐 <b>Kirish va xavfsizlik</b>
/admin — admin rejimiga kirish
/logout — admin rejimidan chiqish
/setadminpassword — admin parolini almashtirish

🎬 <b>Kino va video boshqaruvi</b>
/add — yangi kino yoki serial yaratish
/confirm — kiritilgan kontentni tasdiqlash
/addunit KOD part QISM — filmga yangi qism qo‘shish
/addunit KOD episode FASL EPIZOD — serialga epizod qo‘shish
/upload — video yuklash yoki yangi qismga video biriktirish
/missing — yetishmayotgan poster, ma’lumot, til va sifatlarni ko‘rish hamda to‘ldirish
/delete KOD — kontentni arxivlash va katalog postini olib tashlash

📢 <b>Katalog va tekshiruv</b>
/publish KOD — katalog postini yangilash yoki joylash
/checkchannels — kanal huquqlarini tekshirish

📊 <b>Nazorat</b>
/stats — statistika va to‘liq yuklangan kinolar ro‘yxati
/cancel — joriy admin jarayonini bekor qilish

📌 <b>Admin bo‘limlari</b>
Yetishmayotgan qismlar — poster, metadata va video variantlarini to‘ldirish.
Buyruqlardagi KOD, QISM, FASL va EPIZOD o‘rniga haqiqiy qiymatlarni yozing.`,
    {parse_mode:'HTML',...adminMenuKeyboard()}
  );
});
bot.action('admin:logout',async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Admin sessiyasi faol emas.',{show_alert:true});
  await ctx.answerCbQuery('Admin rejimidan chiqildi');
  adminUsers.delete(ctx.from.id);
  pendingPasswordChange.delete(ctx.from.id);
  await pool.query('DELETE FROM admin_sessions WHERE telegram_user_id=$1',[ctx.from.id]);
  return ctx.reply('Admin rejimidan chiqdingiz.',homeKeyboard());
});
}

module.exports = { registerAdminMenuHandlers };
