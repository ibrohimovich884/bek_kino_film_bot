function createSubscriptionService({ config, Markup, premiumRepository }) {
  async function subscribed(ctx) {
    if (!config.subscriptionChannelId) return true;
    // Premium foydalanuvchidan kanalga obuna talab qilinmaydi.
    try {
      if (await premiumRepository?.getActiveUntil(ctx.from.id)) return true;
    } catch (error) {
      console.error('Premium check:', error.message);
    }
    try {
      const member = await ctx.telegram.getChatMember(config.subscriptionChannelId, ctx.from.id);
      return ['creator', 'administrator', 'member'].includes(member.status)
        || (member.status === 'restricted' && member.is_member);
    } catch (error) {
      console.error('Subscription check:', error.message);
      return false;
    }
  }

  async function checkSubscription(ctx) {
    if (await subscribed(ctx)) return true;
    const buttons = [];
    if (config.subscriptionUrl) {
      buttons.push([Markup.button.url('📢 Kanalga obuna bo‘lish', config.subscriptionUrl)]);
    }
    buttons.push([Markup.button.callback('🔄 Obunani tekshirish', 'subscription:check')]);
    await ctx.reply('Botdan foydalanish uchun majburiy kanalga obuna bo‘ling.', Markup.inlineKeyboard(buttons));
    return false;
  }

  return { subscribed, checkSubscription };
}

module.exports = { createSubscriptionService };
