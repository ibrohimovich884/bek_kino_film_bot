// /start va foydalanuvchini ro‘yxatga olish.
module.exports = function registerStartHandler({ bot, userRepository, checkSubscription, search, sendHome }) {
  bot.start(async ctx => {
    if (ctx.from) {
      await userRepository.registerStart({
        telegramUserId: ctx.from.id,
        firstName: ctx.from.first_name,
        username: ctx.from.username
      });
    }

    if (ctx.startPayload && /^\\d{1,8}$/.test(ctx.startPayload)) {
      if (!(await checkSubscription(ctx, ctx.startPayload))) return;
      return search(ctx, ctx.startPayload);
    }

    if (!(await checkSubscription(ctx))) return;
    return sendHome(ctx);
  });
};
