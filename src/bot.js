const { Telegraf, Markup } = require('telegraf');
const config = require('./config');
const { pool } = require('./db');
const { uniqueContentId, uniqueUploadCode, slugify } = require('./utils');
const { escapeHtml, fitCaptionLines, formatDuration } = require('./utils/telegram');
const { homeKeyboard, adminMenuKeyboard } = require('./keyboards/mainMenu');
const { detectVideoQuality, extractVideoMetadata } = require('./services/videoMetadata');
const { createSubscriptionService } = require('./services/subscriptionService');
const { createCatalogService } = require('./services/catalogService');
const { createAdminSessionRepository } = require('./repositories/adminSessionRepository');
const registerFavoriteHandlers = require('./handlers/user/favorites');
const registerRatingHandlers = require('./handlers/user/rating');
const createUserContentService = require('./services/userContentService');
const registerStartHandler = require('./handlers/user/start');
const registerUserMenuHandlers = require('./handlers/user/menu');
const registerCatalogBrowseHandlers = require('./handlers/catalog/browse');
const handleCatalogSearch = require('./handlers/catalog/search');
const registerContentDetailsHandlers = require('./handlers/content/details');
const registerContentVideoHandlers = require('./handlers/content/video');
const registerAdminAuthHandlers = require('./handlers/admin/auth');
const registerAdminMenuHandlers = require('./handlers/admin/menu');
const registerAdminContentWizard = require('./handlers/admin/contentWizard');
const registerAdminUploadHandlers = require('./handlers/admin/upload');
const registerAdminMissingHandlers = require('./handlers/admin/missing');

const bot = new Telegraf(config.botToken);
const { subscribed, checkSubscription } = createSubscriptionService({ config, Markup });
const { contentByCode, publishCatalog } = createCatalogService({
  pool, config, bot, Markup, escapeHtml, fitCaptionLines
});
const adminSessions = createAdminSessionRepository(pool);
const adminSession = adminSessions.getByTelegramUserId;
const userContentService = createUserContentService({
  pool, config, bot, Markup, homeKeyboard, escapeHtml, fitCaptionLines, contentByCode
});
const { catalogNotFound, touchUser, sendHome, showVariants, search, sendVariant } = userContentService;
const adminUsers = new Set();
const pendingAdminAuth = new Set();
const pendingPasswordChange = new Set();
const isAdmin = ctx => ctx.chat?.type === 'private' && adminUsers.has(ctx.from?.id);
const adminAuth = registerAdminAuthHandlers({
  bot, pool, config, homeKeyboard, adminMenuKeyboard, adminUsers,
  pendingAdminAuth, pendingPasswordChange, isAdmin
});
const initializeAdminPassword = adminAuth.initializeAdminPassword;
const handleAdminAuthText = adminAuth.handleAdminAuthText;
registerAdminMenuHandlers({ bot, isAdmin, adminMenuKeyboard });
// Har qanday yangi admin buyrug‘i avvalgi wizardni bekor qiladi.
// /confirm qoralamani tasdiqlashi kerak, shu sababli u istisno.
bot.use(async (ctx,next)=>{
  const text=ctx.message?.text || '';
  const command=text.match(/^\/([a-z0-9_]+)(?:@\w+)?(?:\s|$)/i)?.[1]?.toLowerCase();
  if (isAdmin(ctx) && command && command!=='cancel') {
    if (command==='confirm') {
      await pool.query("DELETE FROM admin_sessions WHERE telegram_user_id=$1 AND step<>'confirm'",[ctx.from.id]);
    } else {
      await pool.query('DELETE FROM admin_sessions WHERE telegram_user_id=$1',[ctx.from.id]);
    }
  }
  return next();
});

const adminContentWizard = registerAdminContentWizard({
  bot, pool, Markup, adminSession, isAdmin, uniqueContentId, slugify, publishCatalog
});
const { showAddPicker, continueAddPicker, handleAdminWizardText } = adminContentWizard;
const adminUpload = registerAdminUploadHandlers({
  bot, pool, config, Markup, adminSession, isAdmin, homeKeyboard, catalogNotFound,
  publishCatalog, uniqueUploadCode, detectVideoQuality, extractVideoMetadata,
  escapeHtml, fitCaptionLines, formatDuration
});
const { showUploadContents, startUploadForContent, showUploadUnits, completeUpload, handleUploadVideo, handleUploadText } = adminUpload;
const adminMissing = registerAdminMissingHandlers({
  bot, pool, Markup, adminSession, isAdmin, publishCatalog, startUploadForContent, slugify
});
const { showMissingVersions, continueMissingCompletion, handleMissingText, handleMissingPhoto } = adminMissing;

registerFavoriteHandlers({ bot, pool, checkSubscription, Markup });
registerRatingHandlers({ bot, pool, checkSubscription, escapeHtml });
registerStartHandler({ bot, pool, checkSubscription, search, sendHome });
registerUserMenuHandlers({ bot, checkSubscription, subscribed, sendHome, homeKeyboard });
registerCatalogBrowseHandlers({ bot, pool, checkSubscription, Markup, homeKeyboard });
registerContentDetailsHandlers({ bot, pool, checkSubscription, Markup, search, catalogNotFound, showVariants });
registerContentVideoHandlers({ bot, checkSubscription, sendVariant });
bot.action('noop',ctx=>ctx.answerCbQuery('Bu tugma hozircha faol emas.'));

bot.action('admin:stats',async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Avval /admin orqali kiring.',{show_alert:true});
  await ctx.answerCbQuery();
  return sendStats(ctx);
});
bot.on('photo',async(ctx,next)=>{
  if (!isAdmin(ctx)) return next();
  const s=await adminSession(ctx.from.id);
  const missingResult=await handleMissingPhoto(ctx,s);
  if (missingResult!==undefined) return missingResult;
  if (!s || s.step!=='poster') return next();
  const d={...s.data,poster_file_id:ctx.message.photo.at(-1).file_id};
  await pool.query("UPDATE admin_sessions SET step='year',data=$2,updated_at=NOW() WHERE telegram_user_id=$1",
    [ctx.from.id,JSON.stringify(d)]);
  return ctx.reply('Chiqarilgan yilini yuboring (masalan 2024) yoki o‘tkazib yuboring:',Markup.inlineKeyboard([[Markup.button.callback('⏭ Davom etish','addskip:year')]]));
});
bot.on('text',async(ctx,next)=>{
  const textValue=ctx.message.text.trim();
  const authResult=await handleAdminAuthText(ctx,next);
  if (authResult!==undefined) return authResult;
  if (ctx.message.text.startsWith('/')) return next();
  if (isAdmin(ctx)) {
    const s=await adminSession(ctx.from.id);
    if (s) {
      const value=ctx.message.text.trim(), d={...s.data};
      const missingResult=await handleMissingText(ctx,s,value);
      if (missingResult!==undefined) return missingResult;
      const wizardResult=await handleAdminWizardText(ctx,s,value);
      if (wizardResult!==undefined) return wizardResult;
      const uploadResult=await handleUploadText(ctx,s,value);
      if (uploadResult!==undefined) return uploadResult;
    }
  }
  return handleCatalogSearch(ctx,{ touchUser, checkSubscription, search });
});
// Admin: kontentni xavfsiz o'chirish (bazada archived holatiga o'tkaziladi).
bot.command('delete',async ctx=>{
  if (!isAdmin(ctx)) return ctx.reply('Ruxsat yo‘q.');
  const code=(ctx.message.text.split(/\s+/)[1] || '').trim();
  if (!/^\d{1,8}$/.test(code)) return ctx.reply('Foydalanish: /delete KINO_KODI');
  const result=await pool.query(
    "SELECT id,title,code,type FROM contents WHERE code=$1 AND status='active'",
    [code]
  );
  if (!result.rowCount) return ctx.reply('Faol kino yoki serial bu kodi bilan topilmadi.');
  const item=result.rows[0];
  return ctx.reply(
    `⚠️ O‘chirishni tasdiqlang:\n\n${item.type==='series'?'📺':'🎬'} ${item.title}\n🔢 Kod: ${item.code}\n\nKontent foydalanuvchilarga ko‘rinmaydi va katalog postidan olib tashlanadi. Shaxsiy arxivdagi video fayllar saqlanadi.`,
    Markup.inlineKeyboard([
      [Markup.button.callback('🗑 Ha, o‘chirilsin',`deleteconfirm:${item.id}`)],
      [Markup.button.callback('Bekor qilish','deletecancel')]
    ])
  );
});
bot.action(/^deleteconfirm:(\d+)$/,async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  await ctx.answerCbQuery();
  const result=await pool.query(
    "UPDATE contents SET status='archived',updated_at=NOW() WHERE id=$1 AND status='active' RETURNING id,title,code,public_chat_id,public_message_id",
    [Number(ctx.match[1])]
  );
  if (!result.rowCount) {
    await ctx.editMessageText('Bu kontent allaqachon o‘chirilgan yoki topilmadi.');
    return;
  }
  const item=result.rows[0];
  let catalogNote='Katalog posti yo‘q yoki sozlanmagan.';
  const chatId=item.public_chat_id || config.catalogChannelId;
  if (chatId && item.public_message_id) {
    try {
      await ctx.telegram.deleteMessage(chatId,Number(item.public_message_id));
      catalogNote='Katalog postidan olib tashlandi.';
    } catch(error) {
      console.error('Catalog post delete failed:',error);
      catalogNote='Katalog postini avtomatik o‘chirish imkoni bo‘lmadi; kanal admini qo‘lda olib tashlashi kerak.';
    }
  }
  await ctx.editMessageText(
    `✅ Kontent o‘chirildi: ${item.title} (${item.code}).\n${catalogNote}\n🔒 Shaxsiy arxivdagi video fayllar saqlanib qoldi.`
  );
});
bot.action('deletecancel',async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  await ctx.answerCbQuery('Bekor qilindi');
  return ctx.editMessageText('O‘chirish bekor qilindi.');
});
// Admin videoni botga yuboradi; bot uni arxiv kanaliga ko'chiradi.
bot.action(/^catalogchoice:(update|replace|add):(\d+)$/,async ctx=>{
  if(!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  const mode=ctx.match[1],contentId=Number(ctx.match[2]);
  await ctx.answerCbQuery('Katalog post tayyorlanmoqda...');
  try {
    const result=await publishCatalog(contentId,{
      replaceExisting:mode==='replace',
      keepExisting:mode==='add'
    });
    if(!result.published) return ctx.editMessageText('⚠️ Katalog post qilinmadi: '+result.reason);
    const messages={
      update:'✅ Katalogdagi mavjud post yangilandi.',
      replace:'✅ Eski “TEZ KUNDA” posti o‘chirildi va kino yangidan joylandi.',
      add:'✅ Eski post saqlandi, yangi post alohida joylandi.'
    };
    return ctx.editMessageText(messages[mode]);
  } catch(error) {
    console.error('Catalog choice action failed:',error);
    return ctx.editMessageText('❌ Katalog postini joylashda xatolik: '+(error.description||error.message));
  }
});

bot.command('findtitle',async ctx=>{
  if (!isAdmin(ctx)) return ctx.reply('Bu buyruq faqat admin uchun.');
  return ctx.reply('Nom bo‘yicha qidiruv o‘chirildi. Kino faqat 1–8 xonali kod orqali topiladi.');
});

bot.command('publish',async ctx=>{
  if (!isAdmin(ctx)) return ctx.reply('Ruxsat yo‘q.');
  const code=(ctx.message.text.split(/\s+/)[1] || '').trim();
  if (!code) return ctx.reply('Foydalanish: /publish KONTENT_KODI');
  const c=await contentByCode(code);
  if (!c) return ctx.reply('Bunday kontent kodi topilmadi.');
  try {
    const result=await publishCatalog(c.id);
    if (result.published) return ctx.reply('✅ Katalog kanalidagi post yangilandi.');
    return ctx.reply('⚠️ Katalog post qilinmadi: '+result.reason);
  } catch(e) {
    console.error('Manual catalog publish failed:',e);
    return ctx.reply('Katalog kanaliga yuborishda xatolik: '+(e.description || e.message));
  }
});
// Video qo'shishning yagona tavsiya etilgan yo'li: /upload.

async function channelDiagnostics() {
  const checks = [
    ['Arxiv kanali', config.archiveChannelId, true],
    ['Katalog kanali', config.catalogChannelId, false],
    ['Obuna kanali', config.subscriptionChannelId, false]
  ];
  const lines = [];
  for (const [label, chatId, mustBeAdmin] of checks) {
    if (!chatId) {
      lines.push(label === 'Arxiv kanali' ? `❌ ${label}: ID sozlanmagan` : `ℹ️ ${label}: sozlanmagan (ixtiyoriy)`);
      continue;
    }
    try {
      const chat = await bot.telegram.getChat(chatId);
      const member = await bot.telegram.getChatMember(chatId, bot.botInfo.id);
      const admin = ['creator', 'administrator'].includes(member.status);
      const canPost = member.status === 'creator' || (member.status === 'administrator' && member.can_post_messages !== false);
      const ok = mustBeAdmin ? admin : (label === 'Katalog kanali' ? canPost : admin);
      lines.push(`${ok ? '✅' : '❌'} ${label}: ${chat.title || chat.username || chatId} — ${member.status}${mustBeAdmin && !admin ? ' (bot admin emas)' : ''}`);
    } catch (error) {
      lines.push(`❌ ${label}: tekshirib bo‘lmadi — ${error.description || error.message}`);
    }
  }
  return lines.join('\n');
}

bot.command('checkchannels',async ctx=>{
  if (!isAdmin(ctx)) return ctx.reply('Ruxsat yo‘q.');
  return ctx.reply('🔎 Kanal sozlamalari:\n' + await channelDiagnostics());
});

async function sendStats(ctx) {
  if (!isAdmin(ctx)) return ctx.reply('Ruxsat yo‘q.');
  const q=await Promise.all([
    pool.query("SELECT COUNT(*)::int n FROM media_variants WHERE status='available'"),
    pool.query("SELECT COUNT(*)::int n FROM contents WHERE type='movie'"),
    pool.query("SELECT COUNT(*)::int n FROM contents WHERE type='series'"),
    pool.query("SELECT COUNT(*)::int n FROM media_variants WHERE status IN ('draft','awaiting_video','error')"),
    pool.query('SELECT COUNT(*)::int n FROM users'),
    pool.query("SELECT COUNT(*)::int n,COALESCE(SUM(start_count),0)::int total FROM users WHERE started_at IS NOT NULL"),
    pool.query('SELECT COUNT(DISTINCT telegram_user_id)::int n,COALESCE(SUM(view_count),0)::int total FROM content_views'),
    pool.query("SELECT c.title,c.code,COUNT(DISTINCT v.telegram_user_id)::int AS viewers, COALESCE(SUM(v.view_count),0)::int AS plays FROM contents c JOIN content_views v ON v.content_id=c.id WHERE c.status='active' GROUP BY c.id ORDER BY viewers DESC,plays DESC LIMIT 10"),
    pool.query('SELECT COUNT(*)::int n FROM user_favorites'),
    pool.query(`WITH unit_flags AS (
      SELECT u.id,u.content_id,
        BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality))='720p') AS has_uzbek_720,
        BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek') AS has_uzbek,
        BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language)) IN ('english','ingliz','inglizcha')) AS has_english,
        BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language)) IN ('russian','rus','ruscha')) AS has_russian,
        BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality)) IN ('480p','360p')) AS has_lower
      FROM content_units u LEFT JOIN media_variants m ON m.content_unit_id=u.id
      WHERE u.unit_type IN ('movie_main','movie_part')
      GROUP BY u.id,u.content_id
    ), movie_flags AS (
      SELECT c.id,
        BOOL_AND(COALESCE(f.has_uzbek_720,FALSE)
          AND COALESCE(f.has_uzbek,FALSE)
          AND COALESCE(f.has_english,FALSE)
          AND COALESCE(f.has_russian,FALSE)
          AND COALESCE(f.has_lower,FALSE)) AS complete
      FROM contents c JOIN unit_flags f ON f.content_id=c.id
      WHERE c.status='active' AND c.type='movie'
      GROUP BY c.id
    )
    SELECT COUNT(*)::int n FROM movie_flags WHERE complete=TRUE`)
  ]);
  const top=q[7].rows.length ? q[7].rows.map((x,i)=>(i+1)+'. '+escapeHtml(x.title)+' · '+escapeHtml(x.code)+' — '+x.viewers+' odam / '+x.plays+' marta').join('\n') : 'Hozircha ko‘rishlar yo‘q.';
  await ctx.reply(
    '📊 <b>BEK KINO STATISTIKASI</b>\n\n'+
    '🎞 <b>Barcha yuklangan videolar:</b> '+q[0].rows[0].n+' ta\n'+
    '🎬 <b>Kinolar soni:</b> '+q[1].rows[0].n+' ta\n'+
    '📺 Seriallar soni: '+q[2].rows[0].n+' ta\n'+
    '✅ Talabga mos to‘liq yuklangan kinolar: '+q[9].rows[0].n+' ta\n'
    +'⏳ Yuklanmagan / xatoli video variantlari: '+q[3].rows[0].n+' ta\n\n'+
    '👥 Bazadagi foydalanuvchilar: '+q[4].rows[0].n+'\n'+
    '🆕 /start bosgan noyob odamlar: '+q[5].rows[0].n+'\n'+
    '🔁 Jami /start bosishlar: '+q[5].rows[0].total+'\n\n'+
    '❤️ Sevimlilarga qo‘shilganlar: '+q[8].rows[0].n+'\n'+
    '👥 Video olgan noyob foydalanuvchilar: '+q[6].rows[0].n+'\n'+
    '▶️ Jami video yuborishlar: '+q[6].rows[0].total+'\n\n'+
    '<b>🔥 TOP 10 ENG KO‘P KO‘RILGAN</b>\n'+top,
    {parse_mode:'HTML',...Markup.inlineKeyboard([
      [Markup.button.callback('📋 To‘liq yuklanganlar ro‘yxati','stats:complete:0')],
      [Markup.button.callback('🔄 Statistikani yangilash','admin:stats')],
      [Markup.button.callback('⬅️ Admin menyusi','admin:commands')]
    ])}
  );
}

async function showCompleteUploads(ctx,page=0) {
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q.',{show_alert:true});
  const pageSize=15,offset=Math.max(0,page)*pageSize;
  const cte = `WITH unit_flags AS (
    SELECT u.id,u.content_id,
      BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality))='720p') AS has_uzbek_720,
      BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek') AS has_uzbek,
      BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language)) IN ('english','ingliz','inglizcha')) AS has_english,
      BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language)) IN ('russian','rus','ruscha')) AS has_russian,
      BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality)) IN ('480p','360p')) AS has_lower
    FROM content_units u LEFT JOIN media_variants m ON m.content_unit_id=u.id
    WHERE u.unit_type IN ('movie_main','movie_part')
    GROUP BY u.id,u.content_id
  ), movie_flags AS (
    SELECT c.id,c.title,c.code,
      BOOL_AND(COALESCE(f.has_uzbek_720,FALSE)
        AND COALESCE(f.has_uzbek,FALSE)
        AND COALESCE(f.has_english,FALSE)
        AND COALESCE(f.has_russian,FALSE)
        AND COALESCE(f.has_lower,FALSE)) AS complete,
      COUNT(f.id)::int AS unit_count
    FROM contents c JOIN unit_flags f ON f.content_id=c.id
    WHERE c.status='active' AND c.type='movie'
    GROUP BY c.id,c.title,c.code
  )`;
  const [items,total]=await Promise.all([
    pool.query(cte+` SELECT c.id,c.title,c.code,c.unit_count,
      (SELECT COUNT(*)::int FROM media_variants m JOIN content_units u ON u.id=m.content_unit_id WHERE u.content_id=c.id AND m.status='available') AS video_count
      FROM movie_flags c WHERE c.complete=TRUE ORDER BY c.title LIMIT $1 OFFSET $2`,[pageSize,offset]),
    pool.query(cte+' SELECT COUNT(*)::int AS total FROM movie_flags WHERE complete=TRUE')
  ]);
  const count=Number(total.rows[0].total),pages=Math.max(1,Math.ceil(count/pageSize));
  if(!items.rowCount) {
    await ctx.answerCbQuery();
    return ctx.reply('📋 Hozircha barcha talablarga javob beradigan to‘liq yuklangan kino yo‘q.',Markup.inlineKeyboard([[Markup.button.callback('🔄 Statistikaga qaytish','admin:stats')],[Markup.button.callback('⬅️ Admin menyusi','admin:commands')]]));
  }
  const lines=items.rows.map((x,i)=>(offset+i+1)+'. '+'🎬 '+escapeHtml(x.title)+' · <code>'+escapeHtml(x.code)+'</code>\n   📂 '+x.unit_count+' qism · 🎞 '+x.video_count+' ta video').join('\n\n');
  const nav=[];
  if(page>0) nav.push(Markup.button.callback('⬅️ Oldingi',`stats:complete:${page-1}`));
  if((page+1)*pageSize<count) nav.push(Markup.button.callback('Keyingi ➡️',`stats:complete:${page+1}`));
  const rows=[]; if(nav.length) rows.push(nav);
  rows.push([Markup.button.callback('🔄 Statistikaga qaytish','admin:stats')],[Markup.button.callback('⬅️ Admin menyusi','admin:commands')]);
  await ctx.answerCbQuery();
  return ctx.reply('📋 <b>TO‘LIQ YUKLANGAN KINOLAR</b>\nJami: '+count+' ta · '+(page+1)+'/'+pages+'-sahifa\n\n'+lines,{parse_mode:'HTML',...Markup.inlineKeyboard(rows)});
}
bot.action(/^stats:complete:(\d+)$/,async ctx=>showCompleteUploads(ctx,Number(ctx.match[1])));
bot.command('stats',sendStats);

// Video arxivga botning /upload sessiyasi orqali ko'chiriladi va
// copyMessage qaytargan message_id bo'yicha bevosita bazaga bog'lanadi.

bot.catch((error,ctx)=>{
  console.error('Bot error:',error);
  if (ctx?.reply) ctx.reply('Xatolik yuz berdi. Keyinroq urinib ko‘ring.').catch(()=>{});
});
module.exports = { bot, channelDiagnostics, initializeAdminPassword };
