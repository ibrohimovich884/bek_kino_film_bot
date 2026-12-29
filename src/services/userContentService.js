// Foydalanuvchi katalogi va kontent oqimi uchun biznes xizmatlari.
module.exports = function createUserContentService({
  config, bot, Markup, homeKeyboard, escapeHtml, fitCaptionLines, contentByCode,
  contentRepository, mediaRepository, userRepository, ratingRepository,
  favoriteRepository, historyRepository, viewEventRepository
}) {
function searchPromptKeyboard() {
  return Markup.inlineKeyboard([
    [Markup.button.callback('❌ Qidiruvni bekor qilish', 'home:search:cancel')]
  ]);
}

async function catalogNotFound(ctx) {
  let catalogUrl = config.catalogUrl;
  if (!catalogUrl && config.catalogChannelId) {
    try {
      const chat = await ctx.telegram.getChat(config.catalogChannelId);
      if (chat.username) catalogUrl = `https://t.me/${chat.username}`;
      else if (chat.invite_link) catalogUrl = chat.invite_link;
    } catch (error) {
      console.error('Catalog link lookup failed:', error.message);
    }
  }
  const linkLine = catalogUrl
    ? `\n📚 Katalog kanalidan ham qidirib ko‘ring: <a href="${escapeHtml(catalogUrl)}">Katalogni ochish</a>`
    : '\n📚 Kinoni katalog kanalimizdan ham qidirib ko‘rishingiz mumkin.';
  return ctx.reply('😕 Afsuski, bu kod bo‘yicha kino topilmadi.' + linkLine + '\n\n🔢 Boshqa kino kodini yuborishingiz mumkin.', {
    parse_mode: 'HTML',
    ...searchPromptKeyboard()
  });
}

async function touchUser(ctx) {
  if (!ctx.from) return;
  await userRepository.touch({
    telegramUserId: ctx.from.id,
    firstName: ctx.from.first_name,
    username: ctx.from.username
  });
}

async function sendHome(ctx) {
  return ctx.reply('🎬 <b>BEK KINO FILM</b>\n\nKino kodini yuboring yoki quyidagi bo‘limlardan birini tanlang.',{
    parse_mode:'HTML',...homeKeyboard()
  });
}

const UNIT_PAGE_SIZE=30;

async function showContent(ctx,content,{page=0,keyboardOnly=false}={}) {
  if (!content) return ctx.reply('Kontent topilmadi.');
  const ready=await mediaRepository.hasAvailableForContent(content.id);
  if (!ready) return ctx.reply('⏳ Bu kino hali tayyor emas. Video yuklangach katalogda paydo bo‘ladi.');
  const [units, rating, mine, favorite, formats]=await Promise.all([
    mediaRepository.listUnitsWithAvailableVariants(content.id),
    ratingRepository.getSummary(content.id),
    ratingRepository.getUserRating(content.id,ctx.from.id),
    favoriteRepository.exists(content.id,ctx.from.id),
    mediaRepository.listAvailableFormatsByContent(content.id)
  ]);

  const availableUnits=units.filter(u=>u.available_count>0);
  const duration=Number(content.duration_minutes);
  const durationText=duration>0
    ? (Math.floor(duration/60)>0 ? Math.floor(duration/60)+' soat ' : '')+(duration%60>0 ? duration%60+' daqiqa' : '')
    : null;
  const languages=[...new Set(formats.map(item=>item.language).filter(Boolean))];
  const qualities=[...new Set(formats.map(item=>item.quality).filter(Boolean))];

  const caption=fitCaptionLines([
    '🎬 <b>'+escapeHtml(content.title)+(content.year ? ' ('+content.year+')' : '')+'</b>',
    '',
    content.country ? '🌍 '+escapeHtml(content.country) : null,
    content.categories?.length ? '🎭 '+content.categories.map(name=>escapeHtml(String(name).toLocaleUpperCase())).join(' · ') : null,
    durationText ? '⏱ '+durationText : null,
    content.age_rating && /^\s*(16\+|18\+)/i.test(String(content.age_rating)) ? '🔞 '+escapeHtml(content.age_rating) : null,
    content.release_date ? '📅 Premyera: '+escapeHtml(String(content.release_date).slice(0,10)) : null,
    content.people?.some(p=>p.role==='director') ? '🎬 Rejissyor: '+content.people.filter(p=>p.role==='director').map(p=>escapeHtml(p.full_name)).join(', ') : null,
    content.people?.some(p=>p.role==='actor') ? '🎭 Aktyorlar: '+content.people.filter(p=>p.role==='actor').slice(0,8).map(p=>escapeHtml(p.full_name)+(p.character_name?' ('+escapeHtml(p.character_name)+')':'')).join(', ') : null,
    content.awards?.length ? '🏆 Mukofotlar: '+content.awards.slice(0,3).map(a=>escapeHtml(a.award_name)+(a.award_year?' ('+a.award_year+')':'')).join('; ') : null,
    content.trailers?.length ? '🎞 Treyler: '+content.trailers.slice(0,2).map(t=>'<a href="'+escapeHtml(t.url)+'">'+escapeHtml(t.language||'Ko‘rish')+'</a>').join(' · ') : null,
    languages.length ? '🌐 '+languages.map(escapeHtml).join(', ') : null,
    qualities.length ? '🎞 '+qualities.map(escapeHtml).join(', ') : null,
    '',
    mine ? '🗳 Sizning bahoyingiz: '+mine.rating+'/5' : null,
    '⭐ Reyting: '+(rating.average===null?'—':rating.average+'/5')+' ('+rating.count+')',
    '🔢 Kod: <code>'+escapeHtml(content.code)+'</code>'
  ].filter(line=>line!==null),1024);

  const pages=Math.max(1,Math.ceil(availableUnits.length/UNIT_PAGE_SIZE));
  const current=Math.min(Math.max(0,page),pages-1);
  const unitButtons=availableUnits.slice(current*UNIT_PAGE_SIZE,(current+1)*UNIT_PAGE_SIZE).map(u=>{
    const label=u.unit_type==='episode'
      ? 'S'+u.season_number+' · E'+u.episode_number+(u.title ? ' — '+u.title : '')
      : u.unit_type==='movie_part'
        ? u.part_number+'-qism'+(u.title ? ' — '+u.title : '')
        : '▶️ Filmni ko‘rish';
    return [Markup.button.callback(label,'unit:'+u.id)];
  });
  const nav=[];
  if (current>0) nav.push(Markup.button.callback('⬅️ Oldingi','units:'+content.id+':'+(current-1)));
  if (current+1<pages) nav.push(Markup.button.callback('Keyingi ➡️','units:'+content.id+':'+(current+1)));
  if (nav.length) unitButtons.push(nav);
  const keyboard=Markup.inlineKeyboard([
    ...(unitButtons.length ? unitButtons : [[Markup.button.callback('Video hali qo‘shilmagan','noop')]]),
    [1,2,3,4,5].map(n=>Markup.button.callback('⭐'+n,'rate:'+content.id+':'+n)),
    [Markup.button.callback(favorite ? '💔 Sevimlilardan olib tashlash' : '❤️ Sevimlilarga qo‘shish','favorite:'+content.id)],
    [Markup.button.callback('🏠 Bosh menyu','home')]
  ]);

  // Sahifa almashganda faqat tugmalar yangilanadi.
  if (keyboardOnly) return ctx.editMessageReplyMarkup(keyboard.reply_markup);

  if (content.poster_file_id) {
    return ctx.replyWithPhoto(content.poster_file_id,{caption,parse_mode:'HTML',...keyboard});
  }
  return ctx.reply(caption,{parse_mode:'HTML',...keyboard});
}
async function showVariants(ctx,unitId,contentId) {
  const variants=await mediaRepository.listAvailableByUnit(unitId);
  if (!variants.length) return ctx.reply('Bu qism/epizod uchun video varianti yo‘q.',Markup.inlineKeyboard([[Markup.button.callback('⬅️ Kontentga qaytish',`content:${contentId}`)],[Markup.button.callback('🏠 Bosh menyu','home')]]));
  return ctx.reply('🎞 Kerakli til va sifatni tanlang:',Markup.inlineKeyboard([
    ...variants.map(v=>[
      Markup.button.callback(`${v.language} · ${v.quality}${v.file_size_mb !== null ? ` · ${Number(v.file_size_mb).toLocaleString('en-US')} MB` : ''}`,
        `variant:${v.id}`)
    ]),
    [Markup.button.callback('⬅️ Kontentga qaytish',`content:${contentId}`)],
    [Markup.button.callback('🏠 Bosh menyu','home')]
  ]));
}

async function search(ctx,value) {
  const q=String(value || '').trim();
  if (!/^\d{1,8}$/.test(q)) {
    return ctx.reply('⚠️ Kod noto‘g‘ri. 1–8 xonali raqam yuboring.', searchPromptKeyboard());
  }

  const results=await contentRepository.findActiveByCode(q);
  if (results.length) {
    const ready=await mediaRepository.hasAvailableForContent(results[0].id);
    if (!ready) return ctx.reply('⏳ Bu kino hali tayyor emas. Video yuklangach katalogda paydo bo‘ladi.\n\n🔢 Boshqa kino kodini yuborishingiz mumkin.', searchPromptKeyboard());
  }

  await userRepository.logSearch({
    telegramUserId: ctx.from.id,
    contentId: results[0]?.id || null,
    searchedValue: q,
    found: results.length>0
  });
  if (!results.length) return catalogNotFound(ctx);
  if (results.length===1) {
    const content=await contentByCode(results[0].code);
    return showContent(ctx,content);
  }
  return ctx.reply('🔎 Topilgan kinolar:',Markup.inlineKeyboard(
    results.map(item=>[Markup.button.callback(`🎬 ${item.title} · ${item.code}`,`content:${item.id}`)])
  ));
}

async function sendRatingPrompt(ctx,contentId) {
  const item=await ratingRepository.getPromptDetails(contentId,ctx.from.id);
  if (!item) return;
  const {title,average:avg,count,my_rating:myRating}=item;
  const text=[
    `⭐ <b>${escapeHtml(title)}</b> filmini baholang!`,
    `BEK reytingi: ${avg===null?'Hali baholanmagan':avg+'/5'} (${count} ta baho)`,
    myRating!==null ? `Sizning bahoyingiz: ${myRating}/5. Uni o‘zgartirishingiz mumkin.` : '1 dan 5 gacha baho tanlang.'
  ].join('\n');
  return ctx.reply(text,{
    parse_mode:'HTML',
    ...Markup.inlineKeyboard([
      [1,2,3,4,5].map(n=>Markup.button.callback(`⭐${n}`,`rate:${contentId}:${n}`))
    ])
  });
}

async function sendVariant(ctx,variantId) {
  const item=await mediaRepository.findAvailableForDelivery(variantId);
  if (!item || !item.source_chat_id || !item.source_message_id) {
    await ctx.reply('Bu video hozircha mavjud emas.');
    return false;
  }
  const username=config.botUsername || bot.botInfo?.username || '';
  const caption=[
    `🎬 <b>${escapeHtml(item.title)}</b>`,
    '',
    `🔢 Kino kodi: <code>${escapeHtml(item.code)}</code>`,
    username ? `🤖 <a href="https://t.me/${username}">@${escapeHtml(username)}</a>` : null
  ].filter(line=>line !== null).join('\n');
  try {
    await ctx.telegram.copyMessage(ctx.chat.id,Number(item.source_chat_id),Number(item.source_message_id),{
      caption,parse_mode:'HTML',protect_content:true
    });
  } catch(e) {
    console.error('copyMessage error:',e.message);
    await ctx.reply('Videoni yuborishda xatolik. Keyinroq urinib ko‘ring.');
    return false;
  }

  try {
    await viewEventRepository.recordView(item.content_id,ctx.from.id);
  } catch(error) {
    console.error('Video sent but view statistics could not be saved:',error);
  }
  try {
    await sendRatingPrompt(ctx,item.content_id);
  } catch(error) {
    console.error('Video sent but rating prompt failed:',error);
  }
  return true;
}
  return { catalogNotFound, touchUser, sendHome, showContent, showVariants, search, sendRatingPrompt, sendVariant };
};
