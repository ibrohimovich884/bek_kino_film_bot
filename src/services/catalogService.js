function createCatalogService({ contentRepository, mediaRepository, config, bot, Markup, escapeHtml, fitCaptionLines }) {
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
        '🍿 <b>Yangi premyera</b>',
        '',
        botUrl ? `📲 Tomosha qilish uchun botga o‘ting: <a href="${botUrl}">BEK KINO FILM</a>` : '👇 BEK KINO FILM botiga o‘ting.'
      ].join('\n');
      // Teaser har doim poster bilan chiqadi (poster yuklangan bo‘lsa).
      // Eski matnli/rasmli postni almashtirib, yangi formatni yuboramiz.
      if (effectiveOldMessageId) {
        try { await bot.telegram.deleteMessage(config.catalogChannelId, effectiveOldMessageId); } catch (_) {}
      }
      const teaserOptions = {
        caption: teaserText,
        parse_mode: 'HTML',
        protect_content: true,
        ...(botUrl ? { reply_markup: Markup.inlineKeyboard([[Markup.button.url('🤖 Botga o‘tish', botUrl)]]).reply_markup } : {})
      };
      const sent = content.poster_file_id
        ? await sendCatalogPhoto(contentId, content.poster_file_id, teaserOptions)
        : await bot.telegram.sendMessage(config.catalogChannelId, teaserText, {
            parse_mode: 'HTML',
            disable_web_page_preview: true,
            ...(botUrl ? { reply_markup: Markup.inlineKeyboard([[Markup.button.url('🤖 Botga o‘tish', botUrl)]]).reply_markup } : {})
          });
      await contentRepository.updatePublicMessage(contentId,sent.chat.id,sent.message_id);
      return { published: true, updated: false, teaser: true, messageId: sent.message_id };
    }

    const languages = [...new Set(variants.map(item => item.language))];
    const qualities = [...new Set(variants.map(item => item.quality))];
    const languageFlags = {
      uzbek: '🇺🇿', uz: '🇺🇿', "o'zbek": '🇺🇿', 'o‘zbek': '🇺🇿', uzbekcha: '🇺🇿',
      russian: '🇷🇺', ru: '🇷🇺', rus: '🇷🇺', ruscha: '🇷🇺',
      english: '🇬🇧', en: '🇬🇧', ingliz: '🇬🇧', inglizcha: '🇬🇧',
      turkish: '🇹🇷', tr: '🇹🇷', turk: '🇹🇷', turkcha: '🇹🇷'
    };
    const languageLine = languages.map(language => {
      const normalized = String(language).trim().toLowerCase();
      const flag = languageFlags[normalized] || '🌐';
      return `${flag} ${escapeHtml(language)}`;
    }).join(', ');
    const caption = fitCaptionLines([
      `🎬 <b>${escapeHtml(content.title)}${content.year ? ` (${content.year})` : ''}</b>`,
      '',
      content.country ? `🌍 <b>Davlat:</b> ${escapeHtml(content.country)}` : null,
      content.duration_minutes ? `⏳ <b>Davomiyligi:</b> ${content.duration_minutes} daqiqa` : null,
      content.categories?.length ? `🎭 <b>Janr:</b> ${content.categories.map(name => escapeHtml(String(name).toLocaleUpperCase())).join(', ')}` : null,
      /^\d+\s*\+/.test(String(content.age_rating || '')) && Number(String(content.age_rating).match(/^\d+/)?.[0]) >= 16
        ? `🔞 <b>Yosh chegarasi:</b> ${escapeHtml(content.age_rating)}` : null,
      content.release_date ? `📅 <b>Premyera:</b> ${escapeHtml(String(content.release_date).slice(0,10))}` : null,
      content.people?.some(p=>p.role==='director') ? `🎬 <b>Rejissyor:</b> ${content.people.filter(p=>p.role==='director').map(p=>escapeHtml(p.full_name)).join(', ')}` : null,
      content.people?.some(p=>p.role==='actor') ? `🎭 <b>Aktyorlar:</b> ${content.people.filter(p=>p.role==='actor').slice(0,8).map(p=>escapeHtml(p.full_name)).join(', ')}` : null,
      content.awards?.length ? `🏆 <b>Mukofotlar:</b> ${content.awards.slice(0,3).map(a=>escapeHtml(a.award_name)+(a.award_year?` (${a.award_year})`:'' )).join('; ')}` : null,
      content.trailers?.length ? `🎞 <b>Treyler:</b> ${content.trailers.slice(0,2).map(t=>`<a href="${escapeHtml(t.url)}">${escapeHtml(t.language || 'Ko‘rish')}</a>`).join(' · ')}` : null,
      languageLine ? `🌐 <b>Tili:</b> ${languageLine}` : null,
      qualities.length ? `🎞 <b>Sifati:</b> ${qualities.map(escapeHtml).join(', ')}` : null,
      '',
      `🔑 <b>Kino kodi:</b> <code>${escapeHtml(content.code)}</code>`,
      botUrl ? `▶️ <a href="${botUrl}?start=${encodeURIComponent(content.code)}">Tomosha qilish</a>` : null
    ].filter(line => line !== null),1024);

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
      ? await sendCatalogPhoto(contentId, content.poster_file_id, {caption,parse_mode:'HTML',protect_content:true})
      : await bot.telegram.sendMessage(config.catalogChannelId,caption,{parse_mode:'HTML',disable_web_page_preview:true,
          ...(botUrl ? {reply_markup:Markup.inlineKeyboard([[Markup.button.url('🤖 Botga o‘tish',`${botUrl}?start=${encodeURIComponent(content.code)}`)]]).reply_markup} : {})});
    await contentRepository.updatePublicMessage(contentId,sent.chat.id,sent.message_id);
    return { published: true, updated: false, teaser: false, messageId: sent.message_id };
  }

  return { contentByCode, publishCatalog };
}

module.exports = { createCatalogService };
