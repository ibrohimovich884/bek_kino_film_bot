// Tavsif boshidagi "Janrlar: ... Rejissyor: ..." qismini olib tashlab, ko'pi bilan 2 gap qoldiradi.
function shortDescription(value, limit = 220) {
  const text = String(value || '')
    .replace(/^\s*Janrlar:[^.]*\.\s*/i, '')
    .replace(/^Rejissyor:.*?(?<!\b\p{Lu})\.(?:\s+|$)/u, '')
    .trim();
  if (!text) return '';
  const sentences = text.match(/[^.!?]+(?:[.!?]+|$)/g) || [text];
  let result = sentences.slice(0, 2).join('').trim();
  if (result.length > limit) result = sentences[0].trim();
  if (result.length > limit) result = `${result.slice(0, limit).replace(/\s+\S*$/, '')}…`;
  return result;
}

function hashtag(name) {
  const clean = String(name).replace(/['‘’ʻʼ`]/g, '').replace(/[^\p{L}\p{N}_]+/gu, '_').replace(/^_+|_+$/g, '');
  return clean ? `#${clean}` : null;
}

function createCatalogService({ contentRepository, mediaRepository, config, bot, escapeHtml, fitCaptionLines }) {
  async function sendCatalogPhoto(contentId, fileId, options) {
    try {
      return await bot.telegram.sendPhoto(config.catalogChannelId, fileId, options);
    } catch (error) {
      const message = String(error.description || error.message || '');
      if (/wrong remote file identifier|wrong padding in the string/i.test(message)) {
        await contentRepository.markPosterInvalid(contentId);
        const retryError = new Error('POSTER_FILE_ID_INVALID: Poster identifikatori yaroqsiz. Yangi poster yuboring.');
        retryError.code = 'POSTER_FILE_ID_INVALID';
        throw retryError;
      }
      throw error;
    }
  }
  async function contentByCode(code) {
    return contentRepository.findByCode(code);
  }

  async function publishCatalog(contentId, options = {}) {
    if (!config.catalogChannelId) {
      return { published: false, reason: 'CATALOG_CHANNEL_ID sozlanmagan' };
    }

    const content = await contentRepository.findPublishableById(contentId);
    if (!content) throw new Error('Kontent bazadan topilmadi.');
    if (content.status==='draft' || !content.poster_file_id) {
      return { published: false, reason: 'Poster hali qo‘shilmagan. Avval /missing bo‘limida poster va ma’lumotlarni to‘ldiring.' };
    }

    if (options.auto && content.catalog_frozen) {
      return { published: false, reason: 'Bu kino uchun avtomatik yangilash o‘chirilgan. Kerak bo‘lsa /publish KOD yuboring.' };
    }

    const variants = await mediaRepository.listAvailableFormatsByContent(contentId);

    const username = config.botUsername || bot.botInfo?.username || '';
    const botUrl = username ? `https://t.me/${username}` : null;
    const oldMessageId = content.public_message_id ? Number(content.public_message_id) : null;
    if (options.replaceExisting && oldMessageId) {
      try { await bot.telegram.deleteMessage(config.catalogChannelId, oldMessageId); }
      catch (error) { console.warn('Old catalog post could not be deleted:', error.description || error.message); }
    }
    // keepExisting: avvalgi postga tegmaymiz, yangi post yaratamiz.
    const effectiveOldMessageId = (options.replaceExisting || options.keepExisting) ? null : oldMessageId;

    // Video hali arxivlanmagan: faqat sirli "Tez kunda" e'loni.
    // Kontent nomi, poster va kino kodi kanalga chiqarilmaydi.
    if (!variants.length) {
      const teaserText = [
        '🚀 <b>TEZ KUNDA!</b>',
        '',
        `🎬 <b>${escapeHtml(content.title)}${content.year ? ` (${content.year})` : ''}</b>`,
        '',
        botUrl ? `▶️ <a href="${botUrl}">BEK KINO bot</a>` : '▶️ BEK KINO bot'
      ].join('\n');
      // Teaser poster bilan chiqadi (poster yuklangan bo‘lsa).
      // Eski matnli/rasmli postni almashtirib, yangi formatni yuboramiz.
      if (effectiveOldMessageId) {
        try { await bot.telegram.deleteMessage(config.catalogChannelId, effectiveOldMessageId); } catch (_) {}
      }
      const sent = content.poster_file_id
        ? await sendCatalogPhoto(contentId, content.poster_file_id, { caption: teaserText, parse_mode: 'HTML' })
        : await bot.telegram.sendMessage(config.catalogChannelId, teaserText, {
            parse_mode: 'HTML', disable_web_page_preview: true
          });
      await contentRepository.updatePublicMessage(contentId,sent.chat.id,sent.message_id);
      return { published: true, updated: false, teaser: true, messageId: sent.message_id };
    }

    const languages = [...new Set(variants.map(item => item.language))];
    const qualities = [...new Set(variants.map(item => item.quality))];
    const description = shortDescription(content.description);
    const genres = (content.categories || []).map(hashtag).filter(Boolean).join(' ');
    const meta = [
      content.duration_minutes ? `${content.duration_minutes} daqiqa` : null,
      content.age_rating ? escapeHtml(content.age_rating) : null
    ].filter(Boolean).join(' · ');
    const formats = [...languages, ...qualities].map(escapeHtml).join(' · ');
    const link = botUrl
      ? `▶️ <a href="${botUrl}?start=${encodeURIComponent(content.code)}">BEK KINO bot</a>`
      : '▶️ BEK KINO bot';
    const caption = fitCaptionLines([
      `🎬 <b>${escapeHtml(content.title)}</b>${content.year ? ` (${content.year})` : ''}`,
      '',
      description ? `📝 ${escapeHtml(description)}` : null,
      description ? '' : null,
      genres ? `🎭 ${genres}` : null,
      content.country ? `🌍 ${escapeHtml(content.country)}` : null,
      meta ? `⏳ ${meta}` : null,
      formats ? `🌐 ${formats}` : null,
      '',
      `🔑 Kod: <code>${escapeHtml(content.code)}</code>`,
      link
    ].filter(line => line !== null), 1024);

    if (effectiveOldMessageId) {
      try {
        // Posterli postda caption, posterdan foydalanilmagan postda matn yangilanadi.
        if (content.poster_file_id) {
          await bot.telegram.editMessageCaption(
            config.catalogChannelId, effectiveOldMessageId, undefined, caption,
            { parse_mode: 'HTML' }
          );
        } else {
          await bot.telegram.editMessageText(
            config.catalogChannelId, effectiveOldMessageId, undefined, caption,
            { parse_mode: 'HTML', disable_web_page_preview: true }
          );
        }
        return { published: true, updated: true, teaser: false };
      } catch (error) {
        // Matn o‘zgarmagan bo‘lsa, postni o‘chirib qayta joylash shart emas.
        if (/message is not modified/i.test(error.description || error.message || '')) {
          return { published: true, updated: false, teaser: false };
        }
        // Eski post turi yangi formatga mos kelmasa, uni qayta yaratamiz.
        console.warn('Catalog post edit failed; replacing message:', error.description || error.message);
        try { await bot.telegram.deleteMessage(config.catalogChannelId, effectiveOldMessageId); } catch (_) {}
      }
    }

    const sent = content.poster_file_id
      ? await sendCatalogPhoto(contentId, content.poster_file_id, {caption,parse_mode:'HTML'})
      : await bot.telegram.sendMessage(config.catalogChannelId,caption,{parse_mode:'HTML',disable_web_page_preview:true});
    await contentRepository.updatePublicMessage(contentId,sent.chat.id,sent.message_id);
    return { published: true, updated: false, teaser: false, messageId: sent.message_id };
  }

  return { contentByCode, publishCatalog };
}

module.exports = { createCatalogService, shortDescription };
