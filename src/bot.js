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
const { createContentRepository } = require('./repositories/contentRepository');
const { createMediaRepository } = require('./repositories/mediaRepository');
const { createUserRepository } = require('./repositories/userRepository');
const { createRatingRepository } = require('./repositories/ratingRepository');
const { createFavoriteRepository } = require('./repositories/favoriteRepository');
const { createHistoryRepository } = require('./repositories/historyRepository');
const { createViewEventRepository } = require('./repositories/viewEventRepository');
const { createAdminAuthRepository } = require('./repositories/adminAuthRepository');
const { createAdminCatalogRepository } = require('./repositories/adminCatalogRepository');
const { createAdminStatsRepository } = require('./repositories/adminStatsRepository');
const { createAdminLoginStore } = require('./repositories/adminLoginStore');
const { createPremiumRepository } = require('./repositories/premiumRepository');
const { createReferralRepository } = require('./repositories/referralRepository');
const { createReferralService } = require('./services/referralService');
const registerPremiumHandlers = require('./handlers/user/premium');
const { createChannelRepository } = require('./repositories/channelRepository');
const registerGateHandlers = require('./handlers/user/gate');
const registerAdminChannelHandlers = require('./handlers/admin/channels');
const registerFavoriteHandlers = require('./handlers/user/favorites');
const registerRatingHandlers = require('./handlers/user/rating');
const createUserContentService = require('./services/userContentService');
const registerStartHandler = require('./handlers/user/start');
const registerUserProfileHandlers = require('./handlers/user/profile');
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
const registerAdminCatalogHandlers = require('./handlers/admin/catalog');
const registerAdminStatsHandlers = require('./handlers/admin/stats');

const bot = new Telegraf(config.botToken);
const contentRepository = createContentRepository(pool);
const mediaRepository = createMediaRepository(pool);
const userRepository = createUserRepository(pool);
const ratingRepository = createRatingRepository(pool);
const favoriteRepository = createFavoriteRepository(pool);
const historyRepository = createHistoryRepository(pool);
const viewEventRepository = createViewEventRepository(pool);
const adminAuthRepository = createAdminAuthRepository(pool);
const adminCatalogRepository = createAdminCatalogRepository(pool);
const adminStatsRepository = createAdminStatsRepository(pool);
const premiumRepository = createPremiumRepository(pool);
const channelRepository = createChannelRepository(pool);
const referralRepository = createReferralRepository(pool);
const { subscribed, checkSubscription, showChannels, channelsSubscribedForUser } = createSubscriptionService({ Markup, premiumRepository, channelRepository });
const referralService = createReferralService({ bot, referralRepository, channelRepository, channelsSubscribedForUser, Markup });
const checkSubscriptionWithReferral = async (ctx, code) => {
  const allowed = await checkSubscription(ctx, code);
  if (allowed) await referralService.completePending(ctx);
  return allowed;
};
const { contentByCode, publishCatalog } = createCatalogService({
  contentRepository, mediaRepository, config, bot, escapeHtml, fitCaptionLines
});
const adminSessions = createAdminSessionRepository(pool);
const adminSession = adminSessions.getByTelegramUserId;
const userContentService = createUserContentService({
  config, bot, Markup, homeKeyboard, escapeHtml, fitCaptionLines, contentByCode,
  contentRepository, mediaRepository, userRepository, ratingRepository,
  favoriteRepository, historyRepository, viewEventRepository
});
const { catalogNotFound, touchUser, sendHome, showContent, showVariants, search, sendVariant } = userContentService;
const adminUsers = createAdminLoginStore(pool);
const pendingAdminAuth = new Set();
const pendingPasswordChange = new Set();
const isAdmin = ctx => ctx.chat?.type === 'private' && adminUsers.has(ctx.from?.id);
// Har qanday yangi admin buyrug‘i avvalgi wizardni bekor qiladi.
// /confirm qoralamani tasdiqlashi kerak, shu sababli u istisno.
bot.use(async (ctx,next)=>{
  const text=ctx.message?.text || '';
  const command=text.match(/^\/([a-z0-9_]+)(?:@\w+)?(?:\s|$)/i)?.[1]?.toLowerCase();
  // Istalgan buyruq parol kutish holatini bekor qiladi, aks holda keyingi matn parol deb olinadi.
  if (command && ctx.from) {
    pendingAdminAuth.delete(ctx.from.id);
    pendingPasswordChange.delete(ctx.from.id);
  }
  if (isAdmin(ctx) && command && command!=='cancel') {
    if (command==='confirm') {
      await adminSessions.clearPendingExceptConfirm(ctx.from.id);
    } else {
      await adminSessions.deleteByTelegramUserId(ctx.from.id);
    }
  }
  return next();
});

const adminAuth = registerAdminAuthHandlers({
  bot, adminAuthRepository, config, homeKeyboard, adminMenuKeyboard, adminUsers,
  pendingAdminAuth, pendingPasswordChange, isAdmin
});
const initializeAdminPassword = adminAuth.initializeAdminPassword;
const handleAdminAuthText = adminAuth.handleAdminAuthText;
registerAdminMenuHandlers({ bot, isAdmin, adminMenuKeyboard });

const adminContentWizard = registerAdminContentWizard({
  bot, pool, Markup, adminSession, isAdmin, uniqueContentId, slugify, publishCatalog
});
const { handleAdminWizardText } = adminContentWizard;
const adminUpload = registerAdminUploadHandlers({
  bot, pool, config, Markup, adminSession, isAdmin, homeKeyboard, catalogNotFound,
  publishCatalog, uniqueUploadCode, detectVideoQuality, extractVideoMetadata,
  escapeHtml, fitCaptionLines, formatDuration
});
const { startUploadForContent, handleUploadText } = adminUpload;
const adminMissing = registerAdminMissingHandlers({
  bot, pool, Markup, adminSession, isAdmin, publishCatalog, startUploadForContent, slugify
});
const { handleMissingText, handleMissingPhoto } = adminMissing;
const adminCatalog = registerAdminCatalogHandlers({ bot, adminCatalogRepository, config, Markup, isAdmin, contentByCode, publishCatalog });
const { channelDiagnostics } = adminCatalog;
const adminStats = registerAdminStatsHandlers({ bot, adminStatsRepository, Markup, isAdmin, escapeHtml });

const { handleChannelText } = registerAdminChannelHandlers({ bot, channelRepository, adminSessions, Markup, isAdmin });
registerGateHandlers({ bot, subscribed, showChannels, search, sendHome, Markup, completePendingReferral: referralService.completePending });
registerFavoriteHandlers({ bot, favoriteRepository, historyRepository, checkSubscription: checkSubscriptionWithReferral, Markup });
registerRatingHandlers({ bot, ratingRepository, checkSubscription: checkSubscriptionWithReferral, escapeHtml });
registerStartHandler({ bot, userRepository, checkSubscription: checkSubscriptionWithReferral, search, sendHome, registerInvite: referralService.registerInvite });
registerUserMenuHandlers({ bot, checkSubscription: checkSubscriptionWithReferral, sendHome, homeKeyboard });
registerUserProfileHandlers({ bot, userRepository, historyRepository, checkSubscription: checkSubscriptionWithReferral, Markup, escapeHtml });
registerCatalogBrowseHandlers({ bot, contentRepository, checkSubscription: checkSubscriptionWithReferral, Markup, homeKeyboard });
registerContentDetailsHandlers({ bot, contentRepository, checkSubscription: checkSubscriptionWithReferral, Markup, search, catalogNotFound, showVariants, showContent });
registerContentVideoHandlers({ bot, checkSubscription: checkSubscriptionWithReferral, sendVariant, mediaRepository, premiumRepository, Markup, isAdmin });
registerPremiumHandlers({ bot, premiumRepository, config, Markup, isAdmin });
bot.command('invite', async ctx => {
  if (!(await checkSubscriptionWithReferral(ctx))) return;
  return referralService.showInvite(ctx);
});
bot.action('home:invite', async ctx => {
  await ctx.answerCbQuery();
  if (!(await checkSubscriptionWithReferral(ctx))) return;
  return referralService.showInvite(ctx, true);
});
bot.on('chat_member', ctx => referralService.handleMembershipUpdate(ctx));
bot.on('my_chat_member', ctx => referralService.handleMembershipUpdate(ctx));
bot.action('noop',ctx=>ctx.answerCbQuery('Bu tugma hozircha faol emas.'));

bot.on('photo',async(ctx,next)=>{
  if (!isAdmin(ctx)) return next();
  const s=await adminSession(ctx.from.id);
  const missingResult=await handleMissingPhoto(ctx,s);
  if (missingResult!==undefined) return missingResult;
  if (!s || s.step!=='poster') return next();
  const d={...s.data,poster_file_id:ctx.message.photo.at(-1).file_id};
  await adminSessions.updateStepAndData(ctx.from.id,'confirm',d);
  return ctx.reply(`🖼 Poster saqlandi.

Tekshiring:
Tur: ${d.type}
O‘zbekcha nomi: ${d.title}
Asl nomi: ${d.original_title || 'Ko‘rsatilmagan'}
Muqobil nomlar: ${d.aliases?.join(', ') || 'Ko‘rsatilmagan'}
Yil: ${d.year ?? 'Ko‘rsatilmagan'}
Davlat: ${d.country || 'Ko‘rsatilmagan'}
Kategoriya: ${d.categories?.join(', ') || 'Ko‘rsatilmagan'}
Yosh chegarasi: ${d.age_rating || 'Ko‘rsatilmagan'}
Davomiyligi: Video yuklangach avtomatik aniqlanadi
Studiya: ${d.studio || 'Ko‘rsatilmagan'}
Poster: Yuklangan
Kod: ${d.code}

Saqlash uchun /confirm, bekor qilish uchun /cancel`);
});
bot.on('text',async(ctx,next)=>{
  const authResult=await handleAdminAuthText(ctx,next);
  if (authResult!==undefined) return authResult;
  if (ctx.message.text.startsWith('/')) return next();
  if (isAdmin(ctx)) {
    const s=await adminSession(ctx.from.id);
    if (s) {
      const value=ctx.message.text.trim();
      const channelResult=await handleChannelText(ctx,s,value);
      if (channelResult!==undefined) return channelResult;
      const missingResult=await handleMissingText(ctx,s,value);
      if (missingResult!==undefined) return missingResult;
      const wizardResult=await handleAdminWizardText(ctx,s,value);
      if (wizardResult!==undefined) return wizardResult;
      const uploadResult=await handleUploadText(ctx,s,value);
      if (uploadResult!==undefined) return uploadResult;
    }
  }
  return handleCatalogSearch(ctx,{ touchUser, checkSubscription: checkSubscriptionWithReferral, search });
});
// Admin videoni botga yuboradi; bot uni arxiv kanaliga ko'chiradi.
// Video qo'shishning yagona tavsiya etilgan yo'li: /upload.

// Video arxivga botning /upload sessiyasi orqali ko'chiriladi va
// copyMessage qaytargan message_id bo'yicha bevosita bazaga bog'lanadi.

bot.catch((error,ctx)=>{
  console.error('Bot error:',error);
  if (ctx?.reply) ctx.reply('Xatolik yuz berdi. Keyinroq urinib ko‘ring.').catch(()=>{});
});
const loadAdminLogins = () => adminUsers.load();
const importSubscriptionChannel = () => channelRepository.importFromEnv({
  chatId: config.subscriptionChannelId, url: config.subscriptionUrl
});
module.exports = { bot, channelDiagnostics, initializeAdminPassword, loadAdminLogins, importSubscriptionChannel };
