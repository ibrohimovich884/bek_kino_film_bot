// Premium obuna: Telegram Stars orqali to'lov, yordam va pulni qaytarish.
const { PLANS, FREE_DAILY_LIMIT } = require('../../services/premiumPlans');

module.exports = function registerPremiumHandlers({ bot, premiumRepository, config, Markup, isAdmin }) {
  const formatDate = value => new Intl.DateTimeFormat('uz-UZ', {
    day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Tashkent'
  }).format(new Date(value));

  const support = config.supportUsername ? `@${config.supportUsername}` : 'bot administratori';

  async function showPremium(ctx) {
    const until = await premiumRepository.getActiveUntil(ctx.from.id);
    const text = [
      '⭐ <b>PREMIUM OBUNA</b>',
      '',
      until ? `✅ Premium faol: ${formatDate(until)} gacha` : `Bepul tarif: kuniga ${FREE_DAILY_LIMIT} ta kino.`,
      '',
      'Premium imkoniyatlari:',
      '• Cheksiz kino',
      '• Majburiy kanal obunasisiz',
      '',
      'Obuna avtomatik yangilanmaydi. Shartlar: /terms'
    ].join('\n');
    const buttons = Object.entries(PLANS).map(([key, plan]) => [
      Markup.button.callback(`${plan.title} · ${plan.stars} ⭐`, `premium:buy:${key}`)
    ]);
    buttons.push([Markup.button.callback('🏠 Bosh menyu', 'home')]);
    return ctx.reply(text, { parse_mode: 'HTML', ...Markup.inlineKeyboard(buttons) });
  }

  bot.command('premium', showPremium);
  bot.action('home:premium', async ctx => {
    await ctx.answerCbQuery();
    return showPremium(ctx);
  });

  bot.action(/^premium:buy:(month|quarter)$/, async ctx => {
    await ctx.answerCbQuery();
    if (ctx.chat?.type !== 'private') return;
    const key = ctx.match[1];
    const plan = PLANS[key];
    return ctx.replyWithInvoice({
      title: plan.title,
      description: `${plan.days} kun: cheksiz kino, majburiy obunasiz.`,
      payload: `premium:${key}:${ctx.from.id}`,
      provider_token: '',
      currency: 'XTR',
      prices: [{ label: plan.title, amount: plan.stars }]
    });
  });

  function parseOrder(payload, userId, currency, amount) {
    const parts = String(payload).split(':');
    if (parts.length !== 3) return null;
    const [kind, key, owner] = parts;
    const plan = Object.hasOwn(PLANS, key) ? PLANS[key] : null;
    if (kind !== 'premium' || !plan || Number(owner) !== userId) return null;
    if (currency !== 'XTR' || amount !== plan.stars) return null;
    return { key, plan };
  }

  // Telegram 10 soniya ichida javob kutadi.
  bot.on('pre_checkout_query', ctx => {
    const query = ctx.preCheckoutQuery;
    if (parseOrder(query.invoice_payload, query.from.id, query.currency, query.total_amount)) {
      return ctx.answerPreCheckoutQuery(true);
    }
    return ctx.answerPreCheckoutQuery(false, 'Bu hisob eskirgan. /premium orqali qaytadan tanlang.');
  });

  bot.on('successful_payment', async ctx => {
    const payment = ctx.message.successful_payment;
    const chargeId = payment.telegram_payment_charge_id;
    try {
      // successful_payment ham webhook kabi qayta yuborilishi mumkin; grantdan oldin
      // foydalanuvchi, tarif, valyuta va haqiqiy to'langan summa tekshiriladi.
      const order = parseOrder(
        payment.invoice_payload,
        ctx.from.id,
        payment.currency,
        payment.total_amount
      );
      if (!order) throw new Error('Invalid successful payment order: ' + payment.invoice_payload);
      const { key, plan } = order;
      const until = await premiumRepository.grant({
        chargeId, telegramUserId: ctx.from.id, plan: key, stars: payment.total_amount, days: plan.days
      });
      return ctx.reply(`✅ To‘lov qabul qilindi. Premium ${formatDate(until)} gacha faol.`);
    } catch (error) {
      console.error(`PAYMENT NOT SAVED user=${ctx.from.id} charge=${chargeId}:`, error);
      return ctx.reply(`⚠️ To‘lov olindi, lekin obunani yoqishda xatolik bo‘ldi. ${support}ga shu kodni yuboring:\n${chargeId}`);
    }
  });

  bot.command('terms', ctx => ctx.reply([
    'Premium obuna shartlari:',
    `• ${Object.values(PLANS).map(p => `${p.days} kun — ${p.stars} ⭐`).join(', ')}.`,
    '• Obuna avtomatik yangilanmaydi.',
    '• To‘lov bo‘yicha muammo yoki pulni qaytarish: /paysupport'
  ].join('\n')));

  bot.command('paysupport', async ctx => {
    const last = await premiumRepository.lastPayment(ctx.from.id);
    const lines = [`To‘lov bo‘yicha yordam uchun ${support}ga yozing.`];
    if (last) lines.push('', 'Xabaringizga shu to‘lov kodini qo‘shing:', last.charge_id);
    return ctx.reply(lines.join('\n'));
  });

  bot.command('refund', async ctx => {
    if (!isAdmin(ctx)) return ctx.reply('Ruxsat yo‘q.');
    const chargeId = ctx.message.text.split(/\s+/)[1];
    if (!chargeId) return ctx.reply('Foydalanish: /refund TOLOV_KODI');
    const payment = await premiumRepository.findPayment(chargeId);
    if (!payment) return ctx.reply('Bunday to‘lov topilmadi.');
    if (payment.refunded_at) return ctx.reply('Bu to‘lov allaqachon qaytarilgan.');
    try {
      await ctx.telegram.callApi('refundStarPayment', {
        user_id: Number(payment.telegram_user_id), telegram_payment_charge_id: chargeId
      });
    } catch (error) {
      return ctx.reply('Qaytarib bo‘lmadi: ' + (error.description || error.message));
    }
    await premiumRepository.markRefunded(chargeId);
    return ctx.reply(`✅ ${payment.stars} ⭐ qaytarildi, obuna muddati ${payment.days} kunga qisqartirildi.`);
  });
};
