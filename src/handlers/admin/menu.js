// Admin boshqaruv menyusi va buyruqlar ro‘yxati.
module.exports = function registerAdminMenuHandlers({ bot, isAdmin, adminMenuKeyboard }) {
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
/refund TOLOV_KODI — Stars to‘lovini qaytarish

📢 <b>Katalog va tekshiruv</b>
/publish KOD — katalog postini yangilash yoki joylash
/checkchannels — kanal huquqlarini tekshirish
/channels — majburiy obuna kanallarini qo‘shish va o‘chirish

📊 <b>Nazorat</b>
/stats — umumiy statistika
/stats/users — foydalanuvchilar statistikasi
/stats/movies — kinolar va seriallar statistikasi
/stats/activity — faollik statistikasi
/stats/searches — qidiruvlar statistikasi va tarixini nusxalash
/cancel — joriy admin jarayonini bekor qilish

📌 <b>Admin bo‘limlari</b>
Yetishmayotgan qismlar — poster, metadata va video variantlarini to‘ldirish.
Buyruqlardagi KOD, QISM, FASL va EPIZOD o‘rniga haqiqiy qiymatlarni yozing.`,
      {parse_mode:'HTML',...adminMenuKeyboard()}
    );
  });
};
