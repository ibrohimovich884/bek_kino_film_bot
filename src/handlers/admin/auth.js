const crypto = require('node:crypto');

module.exports = function registerAdminAuthHandlers({ bot, pool, config, homeKeyboard, adminMenuKeyboard, adminUsers, pendingAdminAuth, pendingPasswordChange, isAdmin }) {
function hashAdminPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (error, derivedKey) => {
      if (error) return reject(error);
      resolve(salt + ':' + derivedKey.toString('hex'));
    });
  });
}
async function verifyAdminPassword(password) {
  const result = await pool.query(
    "SELECT setting_value FROM bot_settings WHERE setting_key='admin_password_hash'"
  );
  if (!result.rowCount) return false;
  const [salt, stored] = result.rows[0].setting_value.split(':');
  if (!salt || !stored) return false;
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (error, derivedKey) => {
      if (error) return reject(error);
      const actual = Buffer.from(derivedKey.toString('hex'), 'hex');
      const expected = Buffer.from(stored, 'hex');
      resolve(actual.length === expected.length && crypto.timingSafeEqual(actual, expected));
    });
  });
}
async function initializeAdminPassword() {
  const existing = await pool.query(
    "SELECT 1 FROM bot_settings WHERE setting_key='admin_password_hash'"
  );
  if (existing.rowCount) return;

  if (!config.adminPassword) {
    console.warn('Admin password is not initialized. Set ADMIN_PASSWORD (8–64 characters) in the hosting environment.');
    return;
  }
  if (config.adminPassword.length < 8 || config.adminPassword.length > 64) {
    throw new Error('ADMIN_PASSWORD must be 8–64 characters long.');
  }
  const passwordHash = await hashAdminPassword(config.adminPassword);
  await pool.query(
    "INSERT INTO bot_settings (setting_key,setting_value) VALUES ('admin_password_hash',$1) ON CONFLICT (setting_key) DO NOTHING",
    [passwordHash]
  );
  console.log('Initial admin password securely initialized in database.');
}


bot.command('admin',async ctx=>{
  if (ctx.chat.type!=='private') return ctx.reply('Xavfsizlik uchun /admin buyrug‘ini bot bilan shaxsiy chatda yuboring.');
  if (isAdmin(ctx)) return ctx.reply('Admin menyusi:',adminMenuKeyboard());
  const configured=await pool.query("SELECT 1 FROM bot_settings WHERE setting_key='admin_password_hash'");
  if (!configured.rowCount) {
    return ctx.reply('🔒 Admin paroli hali sozlanmagan. Hosting sozlamalarida ADMIN_PASSWORD nomli maxfiy o‘zgaruvchini 8–64 belgili parol bilan kiriting va botni qayta ishga tushiring.');
  }
  pendingAdminAuth.add(ctx.from.id);
  return ctx.reply('🔐 Admin parolini yuboring (8–64 belgi). Eski 4 xonali parol bo‘lsa, kirgandan keyin uni yangilash talab qilinadi:');
});
bot.command('logout',async ctx=>{
  pendingAdminAuth.delete(ctx.from.id);
  pendingPasswordChange.delete(ctx.from.id);
  adminUsers.delete(ctx.from.id);
  await pool.query('DELETE FROM admin_sessions WHERE telegram_user_id=$1',[ctx.from.id]);
  return ctx.reply('✅ Admin rejimidan chiqdingiz. Endi oddiy foydalanuvchisiz.',homeKeyboard());
});
bot.command('setadminpassword',async ctx=>{
  if (!isAdmin(ctx)) return ctx.reply('Bu buyruq faqat admin uchun. Avval /admin orqali kiring.');
  pendingPasswordChange.add(ctx.from.id);
  return ctx.reply('Yangi admin parolini yuboring (8–64 belgi, harf va raqam aralash bo‘lishi tavsiya etiladi):');
});

bot.action('admin:logout',async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Admin sessiyasi faol emas.',{show_alert:true});
  await ctx.answerCbQuery('Admin rejimidan chiqildi');
  adminUsers.delete(ctx.from.id);
  pendingPasswordChange.delete(ctx.from.id);
  await pool.query('DELETE FROM admin_sessions WHERE telegram_user_id=$1',[ctx.from.id]);
  return ctx.reply('Admin rejimidan chiqdingiz.',homeKeyboard());
});

  async function handleAdminAuthText(ctx,next) {
    const textValue=ctx.message.text.trim();
  if (pendingAdminAuth.has(ctx.from.id)) {
    if (ctx.chat.type!=='private') return ctx.reply('Parolni bot bilan shaxsiy chatda yuboring.');
    if (textValue.startsWith('/')) return next();
    const lock=await pool.query(
      'SELECT GREATEST(1,CEIL(EXTRACT(EPOCH FROM (locked_until-NOW())))::int) AS seconds FROM admin_login_attempts WHERE telegram_user_id=$1 AND locked_until>NOW()',
      [ctx.from.id]
    );
    if (lock.rowCount) return ctx.reply(`🔒 Juda ko‘p xato urinish. ${lock.rows[0].seconds} soniyadan keyin qayta urinib ko‘ring.`);
    if (!(textValue.length>=8 && textValue.length<=64) && !/^\d{4}$/.test(textValue)) {
      return ctx.reply('Parol 8–64 belgidan iborat bo‘lishi kerak. Eski 4 xonali parol ham faqat bir marta yangilash uchun qabul qilinadi.');
    }
    const valid=await verifyAdminPassword(textValue);
    if (!valid) {
      const failure=await pool.query(
        `INSERT INTO admin_login_attempts (telegram_user_id,failed_attempts,updated_at)
         VALUES ($1,1,NOW())
         ON CONFLICT (telegram_user_id) DO UPDATE SET
           failed_attempts=CASE WHEN admin_login_attempts.locked_until IS NOT NULL AND admin_login_attempts.locked_until<=NOW()
             THEN 1 ELSE admin_login_attempts.failed_attempts+1 END,
           locked_until=CASE WHEN
             (CASE WHEN admin_login_attempts.locked_until IS NOT NULL AND admin_login_attempts.locked_until<=NOW()
               THEN 1 ELSE admin_login_attempts.failed_attempts+1 END)>=5
             THEN NOW()+INTERVAL '15 minutes' ELSE NULL END,
           updated_at=NOW()
         RETURNING failed_attempts,locked_until`,
        [ctx.from.id]
      );
      return ctx.reply(failure.rows[0].locked_until
        ? '⛔ 5 marta xato kiritildi. 15 daqiqaga bloklandingiz.'
        : '❌ Parol noto‘g‘ri. Qayta urinib ko‘ring.');
    }
    await pool.query('DELETE FROM admin_login_attempts WHERE telegram_user_id=$1',[ctx.from.id]);
    pendingAdminAuth.delete(ctx.from.id);
    adminUsers.add(ctx.from.id);
    if (/^\d{4}$/.test(textValue)) {
      pendingPasswordChange.add(ctx.from.id);
      return ctx.reply('⚠️ Eski 4 xonali parol xavfsiz emas. Davom etish uchun yangi 8–64 belgili parol o‘rnating:');
    }
    return ctx.reply('✅ Admin rejimi yoqildi. Boshqaruv menyusi:',adminMenuKeyboard());
  }
  if (pendingPasswordChange.has(ctx.from.id)) {
    if (ctx.chat.type!=='private') return ctx.reply('Yangi parolni shaxsiy chatda yuboring.');
    if (textValue.startsWith('/')) return next();
    if (!isAdmin(ctx)) { pendingPasswordChange.delete(ctx.from.id); return ctx.reply('Admin sessiyasi tugagan.'); }
    if (textValue.length<8 || textValue.length>64) return ctx.reply('Yangi parol 8–64 belgidan iborat bo‘lishi kerak.');
    const passwordHash=await hashAdminPassword(textValue);
    await pool.query(
      "INSERT INTO bot_settings (setting_key,setting_value) VALUES ('admin_password_hash',$1) ON CONFLICT (setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=NOW()",
      [passwordHash]
    );
    pendingPasswordChange.delete(ctx.from.id);
    return ctx.reply('✅ Admin paroli yangilandi. Boshqaruv menyusi:',adminMenuKeyboard());
  }

    return undefined;
  }
  return { initializeAdminPassword, handleAdminAuthText };
};
