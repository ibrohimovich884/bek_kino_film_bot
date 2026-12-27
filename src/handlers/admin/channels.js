// Majburiy obuna kanallarini admin paneldan boshqarish.
const MAX_CHANNELS = 10;
const STEP = 'subchannel_add';

// "@kanal", "https://t.me/kanal" yoki yopiq kanal uchun "-100... https://t.me/+xxx".
function parseChannelInput(value) {
  const text = String(value || '').trim();
  const open = text.match(/^(?:@|(?:https?:\/\/)?t\.me\/)([a-z][a-z0-9_]{3,31})\/?$/i);
  if (open) return { chat: '@' + open[1], url: `https://t.me/${open[1]}` };
  const closed = text.match(/^(-100\d{5,15})\s+(https:\/\/t\.me\/(?:\+|joinchat\/)[\w-]+)$/i);
  if (closed) return { chat: Number(closed[1]), url: closed[2] };
  return null;
}

function registerAdminChannelHandlers({ bot, channelRepository, adminSessions, Markup, isAdmin }) {
  async function showChannelList(ctx) {
    const channels = await channelRepository.list();
    const buttons = channels.map(c => [Markup.button.callback(`🗑 ${c.title}`, `subch:del:${c.chat_id}`)]);
    buttons.push([Markup.button.callback('➕ Kanal qo‘shish', 'subch:add')]);
    buttons.push([Markup.button.callback('⬅️ Admin menyusi', 'admin:commands')]);
    const lines = channels.map((c, i) => `${i + 1}. ${c.title} — ${c.url}`);
    return ctx.reply(
      ['📢 Majburiy obuna kanallari', '', ...(lines.length ? lines : ['Hozircha kanal yo‘q.']), '', 'O‘chirish uchun kanal tugmasini bosing.'].join('\n'),
      { ...Markup.inlineKeyboard(buttons), link_preview_options: { is_disabled: true } }
    );
  }

  const guard = handler => async ctx => {
    if (!isAdmin(ctx)) {
      return ctx.callbackQuery ? ctx.answerCbQuery('Avval /admin orqali kiring.', { show_alert: true }) : ctx.reply('Ruxsat yo‘q.');
    }
    if (ctx.callbackQuery) await ctx.answerCbQuery();
    return handler(ctx);
  };

  bot.command('channels', guard(showChannelList));
  bot.action('admin:channels', guard(showChannelList));

  bot.action('subch:add', guard(async ctx => {
    await adminSessions.start(ctx.from.id, STEP);
    return ctx.reply([
      'Avval botni kanalga administrator qiling, keyin yuboring:',
      '',
      '• Ochiq kanal: @kanal_nomi yoki https://t.me/kanal_nomi',
      '• Yopiq kanal: ID va taklif havolasi, masalan',
      '-1001234567890 https://t.me/+AbCdEf',
      '',
      'Bekor qilish: /cancel'
    ].join('\n'), { link_preview_options: { is_disabled: true } });
  }));

  bot.action(/^subch:del:(-\d+)$/, guard(async ctx => {
    await channelRepository.remove(ctx.match[1]);
    return showChannelList(ctx);
  }));

  async function handleChannelText(ctx, session, value) {
    if (session.step !== STEP) return undefined;
    const input = parseChannelInput(value);
    if (!input) return ctx.reply('Format noto‘g‘ri. @kanal_nomi yoki "ID havola" yuboring. Bekor qilish: /cancel');
    let chat;
    try {
      chat = await ctx.telegram.getChat(input.chat);
      const member = await ctx.telegram.getChatMember(chat.id, ctx.botInfo.id);
      if (!['administrator', 'creator'].includes(member.status)) throw new Error('not admin');
    } catch (error) {
      console.error('Channel add:', error.message);
      return ctx.reply('Kanalni tekshirib bo‘lmadi. Bot kanalda administrator ekanini tekshirib, qayta yuboring.');
    }
    const existing = await channelRepository.list();
    if (existing.length >= MAX_CHANNELS && !existing.some(c => Number(c.chat_id) === chat.id)) {
      return ctx.reply(`Ko‘pi bilan ${MAX_CHANNELS} ta kanal qo‘shiladi.`);
    }
    await channelRepository.save({ chatId: chat.id, url: input.url, title: (chat.title || 'Kanal').slice(0, 60) });
    await adminSessions.deleteByTelegramUserId(ctx.from.id);
    await ctx.reply('✅ Kanal saqlandi.');
    return showChannelList(ctx);
  }

  return { handleChannelText };
}

module.exports = registerAdminChannelHandlers;
module.exports.parseChannelInput = parseChannelInput;
