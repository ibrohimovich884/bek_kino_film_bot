function createReferralService({ bot, referralRepository, channelRepository, channelsSubscribedForUser, Markup }) {
  async function notify(userId, message) {
    try {
      await bot.telegram.sendMessage(userId, message);
    } catch (error) {
      console.error('Referral notification:', userId, error.message);
    }
  }

  async function registerInvite({ inviterUserId, referredUserId, isNewUser }) {
    if (!isNewUser) return null;
    return referralRepository.createPending({ inviterUserId, referredUserId });
  }

  async function completePending(ctx) {
    const referredUserId = ctx.from?.id;
    if (!referredUserId || !(await channelsSubscribedForUser(ctx, referredUserId))) return false;
    const referral = await referralRepository.activatePending(referredUserId);
    if (!referral) return false;
    await notify(referral.inviter_user_id,
      '🎉 Do‘stingiz taklif havolangiz orqali botga kirdi va barcha majburiy kanallarga obuna bo‘ldi! Sizga 7 kunlik bepul Premium berildi.');
    await notify(referredUserId,
      '✅ Taklif havolasi orqali botga muvaffaqiyatli qo‘shildingiz. Do‘stingizga 7 kunlik Premium taqdim etildi.');
    return true;
  }

  async function suspend(referredUserId) {
    const referral = await referralRepository.suspendByReferredUser(referredUserId);
    if (!referral) return false;
    await notify(referral.inviter_user_id, [
      '⚠️ Do‘stingiz botni blokladi yoki majburiy kanallardan chiqib ketdi.',
      'Sizning shu do‘st orqali olingan 7 kunlik Premium obunangiz vaqtincha bekor qilindi.',
      'Do‘stingiz botga qayta kirib, barcha majburiy kanallarga obuna bo‘lsa, obunangiz qolgan muddati bilan yana faollashadi.'
    ].join('\n'));
    return true;
  }

  async function reactivate(referredUserId, ctx) {
    if (!(await channelsSubscribedForUser(ctx, referredUserId))) return false;
    const pending = await referralRepository.activatePending(referredUserId);
    if (pending) {
      await notify(pending.inviter_user_id,
        '🎉 Do‘stingiz barcha majburiy kanallarga obuna bo‘ldi. Sizga 7 kunlik bepul Premium berildi.');
      await notify(referredUserId,
        '✅ Taklif orqali 7 kunlik Premium do‘stingizga faollashtirildi.');
      return true;
    }

    const reactivated = await referralRepository.reactivateByReferredUser(referredUserId);
    if (!reactivated) return false;
    await notify(reactivated.inviter_user_id,
      '✅ Do‘stingiz botga qaytdi va barcha majburiy kanallarga obuna bo‘ldi. Sizning referal Premium obunangiz qolgan muddati bilan qayta faollashdi.');
    return true;
  }

  async function handleMembershipUpdate(ctx) {
    const update = ctx.update || {};
    const channelUpdate = update.chat_member;
    if (channelUpdate) {
      const channels = await channelRepository.list();
      const chatId = Number(channelUpdate.chat.id);
      if (!channels.some(channel => Number(channel.chat_id) === chatId)) return false;
      const referredUserId = channelUpdate.new_chat_member?.user?.id;
      if (!referredUserId) return false;
      const member = channelUpdate.new_chat_member;
      const isJoined = ['creator', 'administrator', 'member'].includes(member.status)
        || (member.status === 'restricted' && member.is_member === true);
      if (!isJoined) return suspend(referredUserId);
      return reactivate(referredUserId, ctx);
    }

    const botUpdate = update.my_chat_member;
    if (botUpdate && botUpdate.chat?.type === 'private') {
      const referredUserId = botUpdate.chat.id;
      const member = botUpdate.new_chat_member;
      const isJoined = ['creator', 'administrator', 'member'].includes(member.status)
        || (member.status === 'restricted' && member.is_member === true);
      if (!isJoined) return suspend(referredUserId);
      return reactivate(referredUserId, ctx);
    }
    return false;
  }

  async function showInvite(ctx, editMessage = false) {
    const username = ctx.botInfo?.username;
    if (!username) {
      const message = 'Taklif havolasini yaratib bo‘lmadi. Bot username sozlamasini tekshiring.';
      return editMessage ? ctx.editMessageText(message) : ctx.reply(message);
    }
    const link = 'https://t.me/' + username + '?start=ref_' + ctx.from.id;
    const summary = await referralRepository.getSummary(ctx.from.id);
    const message = [
      '🤝 <b>DO‘STLARINGIZNI TAKLIF QILING</b>',
      '',
      'Har bir yangi do‘stingiz taklif havolangiz orqali botga kirib, barcha majburiy kanallarga obuna bo‘lsa, sizga 7 kunlik Premium beriladi.',
      '',
      '⚠️ Do‘stingiz botni bloklasa yoki majburiy kanallardan chiqsa, shu referal Premium vaqtincha to‘xtaydi. U qaytib, barcha kanallarga obuna bo‘lsa, qolgan muddat qayta faollashadi.',
      '',
      '👥 Taklif qilinganlar: ' + Number(summary.total || 0),
      '⭐ Faol referallar: ' + Number(summary.active || 0),
      '⏳ Obunani kutayotganlar: ' + Number(summary.pending || 0),
      '',
      '<code>' + link + '</code>'
    ].join('\n');
    const keyboard = Markup.inlineKeyboard([
      [Markup.button.url('📨 Do‘stga yuborish', 'https://t.me/share/url?url=' + encodeURIComponent(link) + '&text=' + encodeURIComponent('BEK KINO FILM botiga qo‘shiling!'))],
      [Markup.button.callback('🏠 Bosh menyu', 'home')]
    ]);
    return editMessage
      ? ctx.editMessageText(message, { parse_mode: 'HTML', ...keyboard })
      : ctx.reply(message, { parse_mode: 'HTML', ...keyboard });
  }

  return { registerInvite, completePending, handleMembershipUpdate, showInvite };
}

module.exports = { createReferralService };
