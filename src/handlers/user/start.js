// /start va foydalanuvchini ro‘yxatga olish.
module.exports = function registerStartHandler({ bot, pool, checkSubscription, search, sendHome }) {
  bot.start(async ctx => {
    if (ctx.from) {
      await pool.query(
        `INSERT INTO users (telegram_user_id,first_name,username,started_at,start_count)
         VALUES ($1,$2,$3,NOW(),1)
         ON CONFLICT (telegram_user_id) DO UPDATE SET
         first_name=EXCLUDED.first_name,username=EXCLUDED.username,
         last_seen_at=NOW(),started_at=COALESCE(users.started_at,NOW()),
         start_count=users.start_count+1`,
        [ctx.from.id,ctx.from.first_name || null,ctx.from.username || null]
      );
    }
    if (ctx.startPayload && /^\\d{1,8}$/.test(ctx.startPayload)) {
      if (!(await checkSubscription(ctx))) return;
      return search(ctx,ctx.startPayload);
    }
    return sendHome(ctx);
  });
};
