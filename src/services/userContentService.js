// Foydalanuvchi katalogi va kontent oqimi uchun biznes xizmatlari.
module.exports = function createUserContentService({ pool, config, bot, Markup, homeKeyboard, escapeHtml, fitCaptionLines, contentByCode }) {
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
  return ctx.reply('😕 Afsuski, bu kod bo‘yicha kino topilmadi.' + linkLine, {
    parse_mode: 'HTML',
    ...homeKeyboard()
  });
}

async function touchUser(ctx) {
  if (!ctx.from) return;
  await pool.query(
    `INSERT INTO users (telegram_user_id,first_name,username) VALUES ($1,$2,$3)
     ON CONFLICT (telegram_user_id) DO UPDATE SET first_name=EXCLUDED.first_name,
     username=EXCLUDED.username,last_seen_at=NOW()`,
    [ctx.from.id,ctx.from.first_name || null,ctx.from.username || null]
  );
}

async function sendHome(ctx) {
  return ctx.reply('🎬 <b>BEK KINO FILM</b>\n\nKino kodini yuboring yoki quyidagi bo‘limlardan birini tanlang.',{
    parse_mode:'HTML',...homeKeyboard()
  });
}

async function showContent(ctx,content,edit=false) {
  if (!content) return ctx.reply('Kontent topilmadi.');
  const ready=await pool.query("SELECT EXISTS(SELECT 1 FROM media_variants m JOIN content_units u ON u.id=m.content_unit_id WHERE u.content_id=$1 AND m.status='available') AS ready",[content.id]);
  if (!ready.rows[0]?.ready) return ctx.reply('⏳ Bu kino hali tayyor emas. Video yuklangach katalogda paydo bo‘ladi.');
  const [units, rating, mine, favorite]=await Promise.all([
    pool.query(
      `SELECT u.*,COUNT(v.id) FILTER (WHERE v.status='available')::int AS available_count
       FROM content_units u LEFT JOIN media_variants v ON v.content_unit_id=u.id
       WHERE u.content_id=$1 GROUP BY u.id ORDER BY u.sort_order,u.id`,[content.id]),
    pool.query('SELECT ROUND(AVG(rating)::numeric,1) AS average,COUNT(*)::int AS count FROM content_ratings WHERE content_id=$1',[content.id]),
    pool.query('SELECT rating FROM content_ratings WHERE content_id=$1 AND telegram_user_id=$2',[content.id,ctx.from.id]),
    pool.query('SELECT 1 FROM user_favorites WHERE content_id=$1 AND telegram_user_id=$2',[content.id,ctx.from.id])
  ]);
  const avg=rating.rows[0].average;
  const count=rating.rows[0].count;
  const caption=fitCaptionLines([
    `🎬 <b>${escapeHtml(content.title)}</b>`,
    content.year ? `📅 ${content.year}` : null,
    content.country ? `🌍 ${escapeHtml(content.country)}` : null,
    content.age_rating ? `🔞 Yosh chegarasi: ${escapeHtml(content.age_rating)}` : null,
    content.duration_minutes ? `⏱ Davomiyligi: ${Math.floor(content.duration_minutes/60) ? Math.floor(content.duration_minutes/60)+' soat ' : ''}${content.duration_minutes%60 ? content.duration_minutes%60+' daqiqa' : ''}`.trim() : null,
    content.studio ? `🏢 Studiya: ${escapeHtml(content.studio)}` : null,
    `🏷 ${(content.categories || []).map(escapeHtml).join(', ') || 'Kategoriya yo‘q'}`,
    `⭐ BEK reytingi: ${avg === null ? 'Hali baholanmagan' : avg+'/5'} (${count} ta baho)`,
    mine.rowCount ? `🗳 Sizning bahoyingiz: ${mine.rows[0].rating}/5` : null,
    `🔢 Kod: <code>${content.code}</code>`,
    content.description ? escapeHtml(content.description) : null
  ],1024);
  const availableUnits=units.rows.filter(u=>u.available_count>0);
  const buttons=availableUnits.map(u=>{
    const label=u.unit_type==='episode' ? `S${u.season_number} · E${u.episode_number}${u.title ? ' — '+u.title : ''}`
      : u.unit_type==='movie_part' ? `${u.part_number}-qism${u.title ? ' — '+u.title : ''}`
      : '▶️ Filmni ko‘rish';
    return [Markup.button.callback(label,`unit:${u.id}`)];
  });
  const ratingRows=[
    [1,2,3,4,5].map(n=>Markup.button.callback(`⭐${n}`,`rate:${content.id}:${n}`))
  ];
  const keyboard=Markup.inlineKeyboard([
    ...(buttons.length ? buttons : [[Markup.button.callback('Video hali qo‘shilmagan','noop')]]),
    ...ratingRows,
    [Markup.button.callback(favorite.rowCount ? '💔 Sevimlilardan olib tashlash' : '❤️ Sevimlilarga qo‘shish',`favorite:${content.id}`)],
    [Markup.button.callback('🏠 Bosh menyu','home')]
  ]);
  const options={parse_mode:'HTML',...keyboard};
  return edit ? ctx.editMessageText(caption,options) : ctx.reply(caption,options);
}

async function showVariants(ctx,unitId,contentId) {
  const r=await pool.query("SELECT id,language,quality,file_size_mb FROM media_variants WHERE content_unit_id=$1 AND status='available' ORDER BY language,quality",[unitId]);
  if (!r.rowCount) return ctx.reply('Bu qism/epizod uchun video varianti yo‘q.',Markup.inlineKeyboard([[Markup.button.callback('⬅️ Kontentga qaytish',`content:${contentId}`)],[Markup.button.callback('🏠 Bosh menyu','home')]]));
  return ctx.reply('🎞 Kerakli til va sifatni tanlang:',Markup.inlineKeyboard([
    ...r.rows.map(v=>[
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
    return ctx.reply('🔢 Qidiruv faqat 1–8 xonali kino kodi orqali ishlaydi. Kino kodini yuboring.',homeKeyboard());
  }

  const r=await pool.query(
    "SELECT id,title,code FROM contents WHERE code=$1 AND status='active'",
    [q]
  );
  const results=r.rows;
  if (results.length) {
    const ready=await pool.query("SELECT EXISTS(SELECT 1 FROM media_variants m JOIN content_units u ON u.id=m.content_unit_id WHERE u.content_id=$1 AND m.status='available') AS ready",[results[0].id]);
    if (!ready.rows[0]?.ready) return ctx.reply('⏳ Bu kino hali tayyor emas. Video yuklangach katalogda paydo bo‘ladi.',homeKeyboard());
  }

  await pool.query(
    'INSERT INTO search_logs (telegram_user_id,content_id,searched_value,found) VALUES ($1,$2,$3,$4)',
    [ctx.from.id,results[0]?.id || null,q,results.length>0]
  );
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
  const result=await pool.query(
    `SELECT c.title,ROUND(AVG(r.rating)::numeric,1) AS average,
       COUNT(r.rating)::int AS count,
       MAX(r.rating) FILTER (WHERE r.telegram_user_id=$2) AS my_rating
     FROM contents c
     LEFT JOIN content_ratings r ON r.content_id=c.id
     WHERE c.id=$1 AND c.status='active'
     GROUP BY c.id`,
    [contentId,ctx.from.id]
  );
  if (!result.rowCount) return;
  const {title,average:avg,count,my_rating:myRating}=result.rows[0];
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
  const r=await pool.query(
    `SELECT m.source_chat_id,m.source_message_id,c.id AS content_id,c.title,c.code
     FROM media_variants m
     JOIN content_units u ON u.id=m.content_unit_id
     JOIN contents c ON c.id=u.content_id
     WHERE m.id=$1 AND m.status='available' AND c.status='active'`,
    [variantId]
  );
  if (!r.rowCount || !r.rows[0].source_chat_id || !r.rows[0].source_message_id) {
    return ctx.reply('Bu video hozircha mavjud emas.');
  }
  const item=r.rows[0];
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
    return ctx.reply('Videoni yuborishda xatolik. Keyinroq urinib ko‘ring.');
  }

  try {
    await pool.query(
      `WITH history AS (
         INSERT INTO user_watch_history (telegram_user_id,content_id,view_count,last_viewed_at)
         VALUES ($1,$2,1,NOW())
         ON CONFLICT (telegram_user_id,content_id) DO UPDATE SET
           view_count=user_watch_history.view_count+1,last_viewed_at=NOW()
         RETURNING 1
       ), event AS (
         INSERT INTO content_view_events (content_id,telegram_user_id)
         VALUES ($2,$1) RETURNING 1
       ), views AS (
         INSERT INTO content_views (content_id,telegram_user_id,view_count,last_viewed_at)
         VALUES ($2,$1,1,NOW())
         ON CONFLICT (content_id,telegram_user_id) DO UPDATE SET
           view_count=content_views.view_count+1,last_viewed_at=NOW()
         RETURNING 1
       )
       SELECT (SELECT COUNT(*) FROM history) AS history_saved,
              (SELECT COUNT(*) FROM event) AS event_saved,
              (SELECT COUNT(*) FROM views) AS views_saved`,
      [ctx.from.id,item.content_id]
    );
  } catch(error) {
    console.error('Video sent but view statistics could not be saved:',error);
  }
  try {
    await sendRatingPrompt(ctx,item.content_id);
  } catch(error) {
    console.error('Video sent but rating prompt failed:',error);
  }
}
  return { catalogNotFound, touchUser, sendHome, showContent, showVariants, search, sendRatingPrompt, sendVariant };
};
