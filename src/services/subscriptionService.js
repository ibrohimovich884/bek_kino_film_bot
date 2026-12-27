function createSubscriptionService({ Markup, premiumRepository, channelRepository }) {
  async function isMember(ctx, chatId, userId = ctx.from.id) {
    try {
      const member = await ctx.telegram.getChatMember(Number(chatId), userId);
      return ['creator', 'administrator', 'member'].includes(member.status)
        || (member.status === 'restricted' && member.is_member === true);
    } catch (error) {
      console.error('Subscription check:', chatId, userId, error.message);
      return false;
    }
  }

  async function channelsSubscribedForUser(ctx, userId = ctx.from.id) {
    let channels;
    try {
      channels = await channelRepository.list();
    } catch (error) {
      console.error('Required channels list:', error.message);
      return false;
    }
    const results = await Promise.all(channels.map(channel => isMember(ctx, channel.chat_id, userId)));
    return results.every(Boolean);
  }

  async function subscribed(ctx) {
    try {
      if (await premiumRepository?.getActiveUntil(ctx.from.id)) return true;
    } catch (error) {
      console.error('Premium check:', error.message);
    }
    return channelsSubscribedForUser(ctx);
  }

  async function showChannels(ctx, code, { skipButton = true } = {}) {
    let channels;
    try {
      channels = await channelRepository.list();
    } catch (error) {
      console.error('Subscription gate display:', error.message);
      await ctx.reply('Majburiy obuna kanallarini yuklab bo‘lmadi. Iltimos, keyinroq urinib ko‘ring.');
      return false;
    }

    const suffix = /^\d{1,8}$/.test(code || '') ? ':' + code : '';
    const buttons = channels.map(channel => [Markup.button.url('📢 ' + channel.title, channel.url)]);
    buttons.push([Markup.button.callback('✅ Obunani tekshirish', 'subscription:check' + suffix)]);
    if (skipButton) buttons.push([Markup.button.callback('➡️ Obunasiz davom etish', 'subscription:skip' + suffix)]);
    return ctx.reply('Botdan foydalanish uchun quyidagi kanallarga obuna bo‘ling.', Markup.inlineKeyboard(buttons));
  }

  async function checkSubscription(ctx, code) {
    if (await subscribed(ctx)) return true;
    await showChannels(ctx, code);
    return false;
  }

  return { subscribed, channelsSubscribedForUser, checkSubscription, showChannels };
}

module.exports = { createSubscriptionService };
