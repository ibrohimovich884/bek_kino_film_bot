// Admin statistika: umumiy ko'rsatkichlar, foydalanuvchilar, kinolar va faollik.
module.exports = function registerAdminStatsHandlers({ bot, adminStatsRepository, Markup, isAdmin, escapeHtml }) {
  const pageSize = 10;
  const safe = value => escapeHtml(String(value ?? '—'));
  const date = value => value ? new Date(value).toLocaleString('uz-UZ', { timeZone: 'Asia/Tashkent' }) : '—';
  const keyboard = rows => Markup.inlineKeyboard(rows);

  async function sendStats(ctx) {
    if (!isAdmin(ctx)) return ctx.reply('Ruxsat yo‘q.');
    const s = await adminStatsRepository.getOverview();
    const top = s.top_movies.length
      ? s.top_movies.map((x,i) => `${i+1}. ${safe(x.title)} · ${safe(x.code)} — ${x.deliveries} yuborilish / ${x.viewers} user`).join('\n')
      : 'Hozircha video yuborilishlari yo‘q.';
    return ctx.reply(
      '📊 <b>BEK KINO FILM — UMUMIY STATISTIKA</b>\n\n' +
      `👥 Foydalanuvchilar: <b>${s.total_users}</b>\n🆕 Bugun qo‘shilgan: <b>${s.new_users_today}</b>\n🗓 7 kunda: <b>${s.new_users_7d}</b> · 30 kunda: <b>${s.new_users_30d}</b>\n\n` +
      `🟢 Faol 24 soat: <b>${s.active_24h}</b>\n🟢 Faol 7 kun: <b>${s.active_7d}</b>\n🟢 Faol 30 kun: <b>${s.active_30d}</b>\n\n` +
      `🎬 Kinolar: <b>${s.movies}</b> · 📺 Seriallar: <b>${s.series}</b>\n🎞 Mavjud video variantlari: <b>${s.available_videos}</b>\n⏳ Qoralama/xatoli variantlar: <b>${s.unavailable_videos}</b>\n✅ To‘liq mezonga mos kinolar: <b>${s.complete_movies}</b>\n\n` +
      `▶️ Video yuborilishlari: <b>${s.video_deliveries}</b>\n👤 Video olgan noyob userlar: <b>${s.unique_viewers}</b>\n🔎 Qidiruvlar: <b>${s.searches}</b>\n❤️ Sevimlilar: <b>${s.favorites}</b>\n\n` +
      '<b>🔥 TOP 10 — VIDEO YUBORILISHI</b>\n' + top,
      { parse_mode: 'HTML', ...keyboard([
        [Markup.button.callback('👥 Foydalanuvchilar', 'stats:users:0:deliveries')],
        [Markup.button.callback('🎬 Kinolar', 'stats:movies:0:movie:deliveries')],
        [Markup.button.callback('📈 Faollik', 'stats:activity')],
        [Markup.button.callback('🔎 Qidiruvlar tarixi', 'stats:searches')],
        [Markup.button.callback('📋 To‘liq yuklangan kinolar', 'stats:complete:0')],
        [Markup.button.callback('🔄 Yangilash', 'admin:stats')],
        [Markup.button.callback('⬅️ Admin menyusi', 'admin:commands')]
      ]) }
    );
  }

  async function showUsers(ctx, page = 0, sort = 'deliveries', search = '') {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q.', { show_alert: true });
    const { items, total } = await adminStatsRepository.listUsers({ limit: pageSize, offset: page * pageSize, sort, search });
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const lines = items.length ? items.map((u,i) =>
      `${page*pageSize+i+1}. <b>${safe(u.first_name || 'Nomsiz user')}</b> ${u.username ? '@'+safe(u.username) : ''}\n   🎬 ${u.deliveries} yuborilish · ${u.unique_movies} noyob kino\n   🆔 <code>${u.telegram_user_id}</code>`
    ).join('\n\n') : 'Foydalanuvchilar topilmadi.';
    const rows = items.map(u => [Markup.button.callback(
      '👤 ' + String(u.first_name || 'Nomsiz').slice(0,24) + ' · ' + u.deliveries,
      'stats:user:' + u.telegram_user_id
    )]);
    rows.unshift(
      [Markup.button.callback('🎞 Ko‘p video olganlar', 'stats:users:0:deliveries'), Markup.button.callback('🕒 Yaqinda faol', 'stats:users:0:recent')],
      [Markup.button.callback('🆕 Yangi qo‘shilganlar', 'stats:users:0:newest')]
    );
    const nav = [];
    if (page > 0) nav.push(Markup.button.callback('⬅️ Oldingi', `stats:users:${page-1}:${sort}`));
    if ((page+1)*pageSize < total) nav.push(Markup.button.callback('Keyingi ➡️', `stats:users:${page+1}:${sort}`));
    if (nav.length) rows.push(nav);
    rows.push([Markup.button.callback('⬅️ Statistikaga qaytish', 'admin:stats')]);
    const message = `👥 <b>FOYDALANUVCHILAR</b>\nJami: ${total} ta · ${page+1}/${pages}-sahifa\nSaralash: ${sort}\n\n${lines}`;
    if (ctx.callbackQuery) { await ctx.answerCbQuery(); return ctx.editMessageText(message, { parse_mode: 'HTML', ...keyboard(rows) }); }
    return ctx.reply(message, { parse_mode: 'HTML', ...keyboard(rows) });
  }

  async function showUser(ctx, telegramUserId) {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q.', { show_alert: true });
    if (ctx.callbackQuery) await ctx.answerCbQuery();
    const u = await adminStatsRepository.getUserDetails(telegramUserId);
    if (!u) return ctx.reply('Foydalanuvchi topilmadi.');
    const text = `👤 <b>FOYDALANUVCHI PROFILI</b>\n\nIsm: ${safe(u.first_name)}\nUsername: ${u.username ? '@'+safe(u.username) : '—'}\nTelegram ID: <code>${u.telegram_user_id}</code>\nBirinchi faollik: ${date(u.first_seen_at)}\nOxirgi faollik: ${date(u.last_seen_at)}\n\n🎬 Video yuborilishlari: <b>${u.deliveries}</b>\n🍿 Noyob kinolar: <b>${u.unique_movies}</b>\n🔎 Qidiruvlar: <b>${u.searches}</b>\n❤️ Sevimlilar: <b>${u.favorites}</b>\n⭐ Reytinglar: <b>${u.ratings}</b>\n👥 Taklif qilgan do‘stlari: <b>${u.invited_friends}</b>\n💎 Pullik obuna: <b>${u.paid_active ? 'Faol' : 'Faol emas'}</b>\nObuna muddati: ${date(u.paid_until)}`;
    return ctx.reply(text, { parse_mode: 'HTML', ...keyboard([
      [Markup.button.callback('🎬 Video olgan kinolari', 'stats:useractivity:'+telegramUserId+':watched:0')],
      [Markup.button.callback('🔎 Qidiruv tarixi', 'stats:useractivity:'+telegramUserId+':searches:0')],
      [Markup.button.callback('❤️ Sevimlilari', 'stats:useractivity:'+telegramUserId+':favorites:0')],
      [Markup.button.callback('⭐ Baholagan kinolari', 'stats:useractivity:'+telegramUserId+':ratings:0')],
      [Markup.button.callback('⬅️ Foydalanuvchilar', 'stats:users:0:deliveries')]
    ]) });
  }

  async function showUserActivity(ctx, telegramUserId, kind, page = 0) {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q.', { show_alert: true });
    const labels = { watched: 'VIDEO OLGAN KINOLARI', searches: 'QIDIRUV TARIXI', favorites: 'SEVIMLILARI', ratings: 'BAHOLAGAN KINOLARI' };
    const { items, total } = await adminStatsRepository.getUserActivity(telegramUserId, kind, { limit: pageSize, offset: page*pageSize });
    const pages = Math.max(1, Math.ceil(total/pageSize));
    const lines = items.length ? items.map((x,i) => {
      const number = page*pageSize+i+1;
      if (kind === 'searches') return `${number}. <b>${safe(x.searched_value)}</b> · ${x.found ? 'topilgan' : 'topilmagan'}\n   🕒 ${date(x.created_at)}`;
      if (kind === 'ratings') return `${number}. <b>${safe(x.title)}</b> · ⭐ ${x.rating}/5\n   🕒 ${date(x.updated_at)}`;
      if (kind === 'watched') return `${number}. <b>${safe(x.title)}</b> · ${safe(x.code)}\n   ▶️ ${x.deliveries} yuborilish · ${date(x.last_seen)}`;
      return `${number}. <b>${safe(x.title)}</b> · ${safe(x.code)}\n   🕒 ${date(x.created_at)}`;
    }).join('\n\n') : 'Ma’lumot yo‘q.';
    const rows = [];
    const nav = [];
    if (page > 0) nav.push(Markup.button.callback('⬅️ Oldingi', `stats:useractivity:${telegramUserId}:${kind}:${page-1}`));
    if ((page+1)*pageSize < total) nav.push(Markup.button.callback('Keyingi ➡️', `stats:useractivity:${telegramUserId}:${kind}:${page+1}`));
    if (nav.length) rows.push(nav);
    rows.push([Markup.button.callback('⬅️ Foydalanuvchi profili', 'stats:user:'+telegramUserId)]);
    return ctx.editMessageText(`👤 <b>${labels[kind]}</b>\nJami: ${total} ta · ${page+1}/${pages}-sahifa\n\n${lines}`, { parse_mode: 'HTML', ...keyboard(rows) });
  }

  async function showMovies(ctx, page = 0, type = 'movie', sort = 'deliveries') {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q.', { show_alert: true });
    const { items, total } = await adminStatsRepository.listMovies({ limit: pageSize, offset: page*pageSize, type, sort });
    const pages = Math.max(1, Math.ceil(total/pageSize));
    const lines = items.length ? items.map((m,i) =>
      `${page*pageSize+i+1}. <b>${safe(m.title)}</b> · <code>${safe(m.code)}</code>\n   👤 ${m.viewers} user · ▶️ ${m.deliveries} yuborilish\n   ⭐ ${m.average_rating ?? '—'} · 🎞 ${m.available_variants} variant`
    ).join('\n\n') : 'Kinolar topilmadi.';
    const rows = [
      [Markup.button.callback('🎬 Kinolar', 'stats:movies:0:movie:deliveries'), Markup.button.callback('📺 Seriallar', 'stats:movies:0:series:deliveries')],
      [Markup.button.callback('⭐ Reyting bo‘yicha', `stats:movies:0:${type}:rating`), Markup.button.callback('🆕 Yangi', `stats:movies:0:${type}:newest`)]
    ];
    const nav = [];
    if (page > 0) nav.push(Markup.button.callback('⬅️ Oldingi', `stats:movies:${page-1}:${type}:${sort}`));
    if ((page+1)*pageSize < total) nav.push(Markup.button.callback('Keyingi ➡️', `stats:movies:${page+1}:${type}:${sort}`));
    if (nav.length) rows.push(nav);
    rows.push([Markup.button.callback('⬅️ Statistikaga qaytish', 'admin:stats')]);
    const message = `🎬 <b>KONTENT STATISTIKASI</b>\nJami: ${total} ta · ${page+1}/${pages}-sahifa\n\n${lines}`;
    if (ctx.callbackQuery) { await ctx.answerCbQuery(); return ctx.editMessageText(message, { parse_mode: 'HTML', ...keyboard(rows) }); }
    return ctx.reply(message, { parse_mode: 'HTML', ...keyboard(rows) });
  }

  async function showCompleteUploads(ctx, page = 0) {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q.', { show_alert: true });
    const { items, total } = await adminStatsRepository.listCompleteMovies(15, page * 15);
    const pages = Math.max(1, Math.ceil(total / 15));
    const lines = items.length ? items.map((m,i) => `${page*15+i+1}. 🎬 <b>${safe(m.title)}</b> · <code>${safe(m.code)}</code>\n   📂 ${m.unit_count} qism · 🎞 ${m.video_count} video`).join('\n\n') : 'To‘liq yuklangan kino topilmadi.';
    const rows = [];
    const nav = [];
    if (page > 0) nav.push(Markup.button.callback('⬅️ Oldingi', `stats:complete:${page-1}`));
    if ((page+1)*15 < total) nav.push(Markup.button.callback('Keyingi ➡️', `stats:complete:${page+1}`));
    if (nav.length) rows.push(nav);
    rows.push([Markup.button.callback('⬅️ Umumiy statistika', 'admin:stats')]);
    const message = `📋 <b>TO‘LIQ YUKLANGAN KINOLAR</b>\nJami: ${total} ta · ${page+1}/${pages}-sahifa\nMezon: o‘zbekcha 1080p + 720p + 480p + 360p (to‘rttalasi ham shart).\n\n${lines}`;
    if (ctx.callbackQuery) { await ctx.answerCbQuery(); return ctx.editMessageText(message, { parse_mode: 'HTML', ...keyboard(rows) }); }
    return ctx.reply(message, { parse_mode: 'HTML', ...keyboard(rows) });
  }

  async function showActivity(ctx) {
    if (!isAdmin(ctx)) return ctx.reply('Ruxsat yo‘q.');
    const a = await adminStatsRepository.getActivity();
    const fmt = rows => rows.length ? rows.map(x => `${date(x.day).split(' ')[0]} — ${x.deliveries ?? x.new_users ?? x.searches} ${x.deliveries !== undefined ? 'video' : x.new_users !== undefined ? 'yangi user' : 'qidiruv'}`).join('\n') : 'Ma’lumot yo‘q.';
    const message = `📈 <b>FAOLLIK STATISTIKASI</b>\n\n👥 Video olgan userlar:\n24 soat: <b>${a.summary.viewers_24h}</b>\n7 kun: <b>${a.summary.viewers_7d}</b>\n30 kun: <b>${a.summary.viewers_30d}</b>\n\n▶️ Video yuborilishlari (24 soat): <b>${a.summary.deliveries_24h}</b>\n🔎 Qidiruvlar (24 soat): <b>${a.summary.searches_24h}</b> · 7 kun: <b>${a.summary.searches_7d}</b>\n\n<b>Oxirgi 7 kun — video yuborilishlari</b>\n${fmt(a.dailyViews)}\n\n<b>Yangi foydalanuvchilar</b>\n${fmt(a.dailyUsers)}\n\n<b>Qidiruvlar</b>\n${fmt(a.dailySearches)}`;
    return ctx.reply(message, { parse_mode: 'HTML', ...keyboard([[Markup.button.callback('🔄 Yangilash', 'stats:activity')],[Markup.button.callback('⬅️ Umumiy statistika', 'admin:stats')]]) });
  }

  async function showSearchStats(ctx) {
    if (!isAdmin(ctx)) return ctx.reply('Ruxsat yo‘q.');
    const s = await adminStatsRepository.getSearchSummary();
    const message = `🔎 <b>QIDIRUVLAR STATISTIKASI</b>

📅 Bugun: <b>${s.today}</b>
🗓 Joriy hafta: <b>${s.week}</b>
📆 Joriy oy: <b>${s.month}</b>
🌐 Umumiy: <b>${s.total}</b>

✅ Topilgan: <b>${s.found}</b>
❌ Topilmagan: <b>${s.not_found}</b>

Tarixni ko‘rish va nusxalash uchun davrni tanlang.`;
    const rows = [
      [Markup.button.callback('📅 Bugungi tarix', 'stats:searches:today:0')],
      [Markup.button.callback('🗓 Haftalik tarix', 'stats:searches:week:0')],
      [Markup.button.callback('📆 Oylik tarix', 'stats:searches:month:0')],
      [Markup.button.callback('🌐 Barcha tarix', 'stats:searches:all:0')],
      [Markup.button.callback('🔄 Yangilash', 'stats:searches')],
      [Markup.button.callback('⬅️ Umumiy statistika', 'admin:stats')]
    ];
    if (ctx.callbackQuery) {
      await ctx.answerCbQuery();
      return ctx.editMessageText(message, { parse_mode: 'HTML', ...keyboard(rows) });
    }
    return ctx.reply(message, { parse_mode: 'HTML', ...keyboard(rows) });
  }

  async function showSearchHistory(ctx, period = 'all', page = 0) {
    if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q.', { show_alert: true });
    const labels = { today: 'BUGUNGI', week: 'HAFTALIK', month: 'OYLIK', all: 'UMUMIY' };
    const { items, total } = await adminStatsRepository.getSearchHistory(period, { limit: 15, offset: page * 15 });
    const pages = Math.max(1, Math.ceil(total / 15));
    const lines = items.length ? items.map((x, i) => {
      const value = String(x.searched_value ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, 180);
      return `${page * 15 + i + 1}. [${x.found ? 'TOPILDI' : 'TOPILMADI'}] ${value} | ${date(x.created_at)} | ID: ${x.telegram_user_id}`;
    }).join('\n') : 'Qidiruv tarixi topilmadi.';
    const rows = [];
    const nav = [];
    if (page > 0) nav.push(Markup.button.callback('⬅️ Oldingi', `stats:searches:${period}:${page - 1}`));
    if ((page + 1) * 15 < total) nav.push(Markup.button.callback('Keyingi ➡️', `stats:searches:${period}:${page + 1}`));
    if (nav.length) rows.push(nav);
    rows.push([Markup.button.callback('⬅️ Qidiruvlar statistikasi', 'stats:searches')]);
    const message = `🔎 <b>${labels[period]} QIDIRUV TARIXI</b>
Jami: ${total} ta · ${page + 1}/${pages}-sahifa

<pre>${safe(lines)}</pre>

Matnni nusxalash uchun yuqoridagi blokni bosib turing.`;
    if (ctx.callbackQuery) {
      await ctx.answerCbQuery();
      return ctx.editMessageText(message, { parse_mode: 'HTML', ...keyboard(rows) });
    }
    return ctx.reply(message, { parse_mode: 'HTML', ...keyboard(rows) });
  }

  bot.hears(/^\/stats\/users(?:@\w+)?(?:\s|$)/i, ctx => showUsers(ctx));
  bot.hears(/^\/stats\/movies(?:@\w+)?(?:\s|$)/i, ctx => showMovies(ctx));
  bot.hears(/^\/stats\/activity(?:@\w+)?(?:\s|$)/i, ctx => showActivity(ctx));
  bot.hears(/^\/stats\/searches(?:@\w+)?(?:\s|$)/i, ctx => showSearchStats(ctx));

  bot.command('stats', ctx => {
    const suffix = (ctx.message.text || '').replace(/^\/stats(?:@\w+)?/i, '').trim().toLowerCase();
    if (suffix === '/users' || suffix === 'users') return showUsers(ctx);
    if (suffix === '/movies' || suffix === 'movies') return showMovies(ctx);
    if (suffix === '/activity' || suffix === 'activity') return showActivity(ctx);
    if (suffix === '/searches' || suffix === 'searches') return showSearchStats(ctx);
    return sendStats(ctx);
  });
  bot.action('admin:stats', async ctx => { if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q.', {show_alert:true}); await ctx.answerCbQuery(); return sendStats(ctx); });
  bot.action(/^stats:users:(\d+):(deliveries|recent|newest)$/, ctx => showUsers(ctx, Number(ctx.match[1]), ctx.match[2]));
  bot.action(/^stats:user:(\d+)$/, ctx => showUser(ctx, ctx.match[1]));
  bot.action(/^stats:useractivity:(\d+):(watched|searches|favorites|ratings):(\d+)$/, async ctx => {
    await ctx.answerCbQuery();
    return showUserActivity(ctx, ctx.match[1], ctx.match[2], Number(ctx.match[3]));
  });
  bot.action(/^stats:movies:(\d+):(movie|series|all):(deliveries|rating|newest)$/, ctx => showMovies(ctx, Number(ctx.match[1]), ctx.match[2], ctx.match[3]));
  bot.action('stats:activity', async ctx => { await ctx.answerCbQuery(); return showActivity(ctx); });
  bot.action('stats:searches', ctx => showSearchStats(ctx));
  bot.action(/^stats:searches:(today|week|month|all):(\d+)$/, ctx => showSearchHistory(ctx, ctx.match[1], Number(ctx.match[2])));
  bot.action(/^stats:complete:(\d+)$/, ctx => showCompleteUploads(ctx, Number(ctx.match[1])));

  return { sendStats, showUsers, showUser, showUserActivity, showMovies, showActivity, showSearchStats, showSearchHistory, showCompleteUploads };
};
