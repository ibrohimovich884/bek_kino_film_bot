module.exports = function registerStartHandler({ bot, userRepository, checkSubscription, search, sendHome, registerInvite = async () => null }) {
  bot.start(async ctx => {
    let isNewUser = false;
    if (ctx.from) {
      isNewUser = await userRepository.registerStart({
        telegramUserId: ctx.from.id,
        firstName: ctx.from.first_name,
        username: ctx.from.username
      });
    }

    const payload = ctx.startPayload || '';
    const referralMatch = payload.match(/^ref_(\d{5,15})$/);
    if (referralMatch && Number.isSafeInteger(Number(referralMatch[1]))) {
      await registerInvite({
        inviterUserId: Number(referralMatch[1]),
        referredUserId: ctx.from.id,
        isNewUser
      });
    }

    if (/^\d{1,8}$/.test(payload)) {
      if (!(await checkSubscription(ctx, payload))) return;
      return search(ctx, payload);
    }

    if (!(await checkSubscription(ctx))) return;
    return sendHome(ctx);
  });
};
