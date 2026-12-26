const crypto = require('node:crypto');

module.exports = function registerAdminAuthHandlers({
  bot, adminAuthRepository, config, homeKeyboard, adminMenuKeyboard,
  adminUsers, pendingAdminAuth, pendingPasswordChange, isAdmin
}) {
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
    const storedHash = await adminAuthRepository.getPasswordHash();
    if (!storedHash) return false;
    const [salt, stored] = storedHash.split(':');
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
    if (await adminAuthRepository.hasPassword()) return;
    if (!config.adminPassword) {
      console.warn('Admin password is not initialized. Set ADMIN_PASSWORD (8–64 characters) in the hosting environment.');
      return;
    }
    if (config.adminPassword.length < 8 || config.adminPassword.length > 64) {
      throw new Error('ADMIN_PASSWORD must be 8–64 characters long.');
    }
    const passwordHash = await hashAdminPassword(config.adminPassword);
    await adminAuthRepository.insertInitialPasswordHash(passwordHash);
    console.log('Initial admin password securely initialized in database.');
  }

  bot.command('admin', async ctx => {
    if (ctx.chat.type !== 'private') return ctx.reply('Xavfsizlik uchun /admin buyrug‘ini bot bilan shaxsiy chatda yuboring.');
    if (isAdmin(ctx)) return ctx.reply('Admin menyusi:', adminMenuKeyboard());
    if (!(await adminAuthRepository.hasPassword())) {
      return ctx.reply('🔒 Admin paroli hali sozlanmagan. Hosting sozlamalarida ADMIN_PASSWORD nomli maxfiy o‘zgaruvchini 8–64 belgili parol bilan kiriting va botni qayta ishga tushiring.');
    }
    pendingAdminAuth.add(ctx.from.id);
    return ctx.reply('🔐 Admin parolini yuboring:');
  });

  bot.command('logout', async ctx => {
    pendingAdminAuth.delete(ctx.from.id);
    pendingPasswordChange.delete(ctx.from.id);
    await adminUsers.delete(ctx.from.id);
    await adminAuthRepository.deleteAdminSession(ctx.from.id);
    return ctx.reply('✅ Admin rejimidan chiqdingiz. Endi oddiy foydalanuvchisiz.', homeKeyboard());
  });

  bot.command('setadminpassword', async ctx => {
    if (!isAdmin(ctx)) return ctx.reply('Bu buyruq faqat admin uchun. Avval /admin orqali kiring.');
    pendingPasswordChange.add(ctx.from.id);
    return ctx.reply('Yangi admin parolini yuboring (8–64 belgi, harf va raqam aralash bo‘lishi tavsiya etiladi):');
  });

  bot.action('admin:logout', async ctx => {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('Admin sessiyasi faol emas.', { show_alert: true });
    await ctx.answerCbQuery('Admin rejimidan chiqildi');
    await adminUsers.delete(ctx.from.id);
    pendingPasswordChange.delete(ctx.from.id);
    await adminAuthRepository.deleteAdminSession(ctx.from.id);
    return ctx.reply('Admin rejimidan chiqdingiz.', homeKeyboard());
  });

  async function handleAdminAuthText(ctx, next) {
    const textValue = ctx.message.text.trim();

    if (pendingAdminAuth.has(ctx.from.id)) {
      if (ctx.chat.type !== 'private') return ctx.reply('Parolni bot bilan shaxsiy chatda yuboring.');
      if (textValue.startsWith('/')) return next();
      // Parol chat tarixida qolmasin.
      try { await ctx.deleteMessage(); } catch (_) {}

      const lockSeconds = await adminAuthRepository.getActiveLockSeconds(ctx.from.id);
      if (lockSeconds !== null) {
        return ctx.reply(`🔒 Juda ko‘p xato urinish. ${lockSeconds} soniyadan keyin qayta urinib ko‘ring.`);
      }
      if (!(textValue.length >= 8 && textValue.length <= 64) && !/^[0-9]{4}$/.test(textValue)) {
        return ctx.reply('Parol 8–64 belgidan iborat bo‘lishi kerak. Eski 4 xonali parol ham faqat bir marta yangilash uchun qabul qilinadi.');
      }

      const valid = await verifyAdminPassword(textValue);
      if (!valid) {
        const failure = await adminAuthRepository.recordFailedLogin(ctx.from.id);
        return ctx.reply(failure.locked_until
          ? '⛔ 5 marta xato kiritildi. 15 daqiqaga bloklandingiz.'
          : '❌ Parol noto‘g‘ri. Qayta urinib ko‘ring.');
      }

      await adminAuthRepository.clearFailedLogins(ctx.from.id);
      pendingAdminAuth.delete(ctx.from.id);
      await adminUsers.add(ctx.from.id);
      if (/^[0-9]{4}$/.test(textValue)) {
        pendingPasswordChange.add(ctx.from.id);
        return ctx.reply('⚠️ Eski 4 xonali parol xavfsiz emas. Davom etish uchun yangi 8–64 belgili parol o‘rnating:');
      }
      return ctx.reply('✅ Admin rejimi yoqildi. Boshqaruv menyusi:', adminMenuKeyboard());
    }

    if (pendingPasswordChange.has(ctx.from.id)) {
      if (ctx.chat.type !== 'private') return ctx.reply('Yangi parolni shaxsiy chatda yuboring.');
      if (textValue.startsWith('/')) return next();
      if (!isAdmin(ctx)) {
        pendingPasswordChange.delete(ctx.from.id);
        return ctx.reply('Admin sessiyasi tugagan.');
      }
      try { await ctx.deleteMessage(); } catch (_) {}
      if (textValue.length < 8 || textValue.length > 64) {
        return ctx.reply('Yangi parol 8–64 belgidan iborat bo‘lishi kerak.');
      }
      const passwordHash = await hashAdminPassword(textValue);
      await adminAuthRepository.savePasswordHash(passwordHash);
      await adminUsers.deleteOthers?.(ctx.from.id);
      pendingPasswordChange.delete(ctx.from.id);
      return ctx.reply('✅ Admin paroli yangilandi. Boshqaruv menyusi:', adminMenuKeyboard());
    }

    return undefined;
  }

  return { initializeAdminPassword, handleAdminAuthText };
};
