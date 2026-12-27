// Foydalanuvchining faqat ko‘rish uchun shaxsiy profili.
module.exports = function registerUserProfileHandlers({
  bot, userRepository, historyRepository, checkSubscription, Markup, escapeHtml
}) {
  const formatDate = value => {
    if (!value) return 'Noma’lum';
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return 'Noma’lum';
    return new Intl.DateTimeFormat('uz-UZ', {
      day: '2-digit', month: 'long', year: 'numeric', timeZone: 'Asia/Tashkent'
    }).format(date);
  };

  async function showProfile(ctx, editMessage = false) {
    if (!(await checkSubscription(ctx))) return;

    await userRepository.touch({
      telegramUserId: ctx.from.id,
      firstName: ctx.from.first_name,
      username: ctx.from.username
    });

    const [profile, recentHistory] = await Promise.all([
      userRepository.getProfileSummary(ctx.from.id),
      historyRepository.listByUser(ctx.from.id)
    ]);

    if (!profile) {
      const message = 'Profil ma’lumotlarini yuklab bo‘lmadi. Iltimos, /start buyrug‘ini yuboring.';
      return editMessage ? ctx.editMessageText(message) : ctx.reply(message);
    }

    const displayName = profile.first_name || ctx.from.first_name || 'Foydalanuvchi';
    const username = profile.username
      ? '\n🔗 Username: @' + escapeHtml(profile.username)
      : '';
    const averageRating = profile.average_rating === null
      ? '—'
      : Number(profile.average_rating).toFixed(1) + '/5';
    const favoriteGenres = Array.isArray(profile.favorite_genres) && profile.favorite_genres.length
      ? profile.favorite_genres.map(name => escapeHtml(name)).join(', ')
      : 'Hozircha aniqlanmagan';
    const subscriptionLabel = profile.subscription_type === 'premium'
      ? '⭐ Premium (' + (profile.subscription_source === 'mixed' ? 'to‘lov + referal' : profile.subscription_source === 'referral' ? 'referal' : 'to‘lov') + ')'
      : 'Bepul';

    const recentLines = recentHistory.slice(0, 3).map((item, index) =>
      (index + 1) + '. ' + escapeHtml(item.title) + ' · ' + escapeHtml(item.code)
    );
    const text = [
      '👤 <b>MENING PROFILIM</b>',
      '',
      '🧑 Ism: ' + escapeHtml(displayName),
      username,
      '🆔 Telegram ID: <code>' + escapeHtml(String(profile.telegram_user_id)) + '</code>',
      '📅 A’zo bo‘lgan sana: ' + formatDate(profile.joined_at),
      '💎 Obuna turi: ' + subscriptionLabel,
      '',
      '📊 <b>SHAXSIY STATISTIKA</b>',
      '🎬 Noyob ko‘rilgan kinolar: ' + Number(profile.watched_count || 0),
      '▶️ Jami video yuborishlar: ' + Number(profile.total_views || 0),
      '❤️ Sevimli kinolar: ' + Number(profile.favorites_count || 0),
      '🎭 Sevimli janrlar: ' + favoriteGenres,
      '⭐ Baholangan kinolar: ' + Number(profile.ratings_count || 0),
      '📈 Siz bergan baholarning o‘rtachasi: ' + averageRating,
      '',
      '🕘 <b>Oxirgi ko‘rilgan kinolar</b>',
      ...(recentLines.length ? recentLines : ['Hozircha ko‘rilgan kino yo‘q.']),
      '',
      '<i>Profil ma’lumotlari hozircha faqat ko‘rish uchun.</i>'
    ].filter(line => line !== null).join('\n');

    const buttons = recentHistory.slice(0, 3).map(item => [
      Markup.button.callback('🎬 ' + item.title + ' · ' + item.code, 'content:' + item.id)
    ]);
    buttons.push([Markup.button.callback('🏠 Bosh menyu', 'home')]);
    const options = { parse_mode: 'HTML', ...Markup.inlineKeyboard(buttons) };

    return editMessage
      ? ctx.editMessageText(text, options)
      : ctx.reply(text, options);
  }

  bot.command('profile', ctx => showProfile(ctx));
  bot.action('home:profile', async ctx => {
    await ctx.answerCbQuery();
    return showProfile(ctx, true);
  });
};
