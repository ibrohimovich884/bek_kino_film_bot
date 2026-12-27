// Video tanlash, variant yaratish, arxivlash va sifatni tekshirish.
module.exports = function registerAdminUploadHandlers({ bot, pool, config, Markup, adminSession, isAdmin, homeKeyboard, catalogNotFound, publishCatalog, uniqueUploadCode, detectVideoQuality, extractVideoMetadata, escapeHtml, fitCaptionLines, formatDuration }) {
async function showUploadContents(ctx,page=0) {
  const pageSize=20, offset=page*pageSize;
  const [r,total]=await Promise.all([
    pool.query("SELECT id,title,code,type FROM contents WHERE status='active' ORDER BY title LIMIT $1 OFFSET $2",[pageSize,offset]),
    pool.query("SELECT COUNT(*)::int AS total FROM contents WHERE status='active'")
  ]);
  const pages=Math.max(1,Math.ceil(total.rows[0].total/pageSize));
  if (!r.rowCount && page>0) return showUploadContents(ctx,page-1);
  if (!r.rowCount) return ctx.reply('Avval /add orqali kontent yarating.');
  const rows=r.rows.map(c=>[
    Markup.button.callback(`${c.type==='series'?'📺':'🎬'} ${c.title} · ${c.code}`,`uploadcontent:${c.id}`)
  ]);
  const nav=[];
  if (page>0) nav.push(Markup.button.callback('⬅️ Oldingi','uploadpage:'+(page-1)));

  if (page+1<pages) nav.push(Markup.button.callback('Keyingi ➡️','uploadpage:'+(page+1)));
  if (nav.length) rows.push(nav);
  rows.push([Markup.button.callback('❌ Bekor qilish','uploadcancel')]);
  return ctx.reply(`📤 <b>Video qo‘shish</b> · ${page+1}/${pages}\nKerakli film yoki serialni tanlang:`,{parse_mode:'HTML',...Markup.inlineKeyboard(rows)});
}

bot.action('admin:upload',async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Avval /admin orqali kiring.',{show_alert:true});
  await ctx.answerCbQuery();
  await pool.query(
    "INSERT INTO admin_sessions (telegram_user_id,step,data) VALUES ($1,'upload_content','{}') ON CONFLICT (telegram_user_id) DO UPDATE SET step='upload_content',data='{}',updated_at=NOW()",
    [ctx.from.id]
  );
  return showUploadContents(ctx,0);
});

bot.command('upload',async ctx=>{
  if (!isAdmin(ctx)) return ctx.reply('Ruxsat yo‘q.');
  await pool.query(
    "INSERT INTO admin_sessions (telegram_user_id,step,data) VALUES ($1,'upload_content','{}') ON CONFLICT (telegram_user_id) DO UPDATE SET step='upload_content',data='{}',updated_at=NOW()",
    [ctx.from.id]);
  return showUploadContents(ctx,0);
});
bot.action(/^uploadpage:(\d+)$/,async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  const session=await adminSession(ctx.from.id);
  if (!session || session.step!=='upload_content') return ctx.answerCbQuery('Upload jarayoni tugagan. /upload ni qayta boshlang.',{show_alert:true});
  await ctx.answerCbQuery();
  return showUploadContents(ctx,Number(ctx.match[1]));
});
bot.action('uploadcancel',async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  await ctx.answerCbQuery('Bekor qilindi');
  await pool.query('DELETE FROM admin_sessions WHERE telegram_user_id=$1',[ctx.from.id]);
  return ctx.reply('Upload bekor qilindi.',homeKeyboard());
});

async function startUploadForContent(ctx,id,missingCategory=null) {
  const c=await pool.query("SELECT id,title FROM contents WHERE id=$1 AND status='active'",[id]);
  if (!c.rowCount) return ctx.reply('Kino topilmadi yoki faol emas.');
  const allowed=['720','uzbek','english','russian','lower'];
  if (missingCategory && !allowed.includes(missingCategory)) return ctx.reply('Yetishmayotgan bo‘lim topilmadi.');
  await pool.query(
    "INSERT INTO admin_sessions (telegram_user_id,step,data) VALUES ($1,'upload_unit',$2) ON CONFLICT (telegram_user_id) DO UPDATE SET step='upload_unit',data=EXCLUDED.data,updated_at=NOW()",
    [ctx.from.id,JSON.stringify({content_id:id,content_title:c.rows[0].title,...(missingCategory?{missingCategory}:{})})]
  );
  return showUploadUnits(ctx,id);
}
async function showUploadUnits(ctx,contentId,page=0) {
  const c=await pool.query("SELECT id,title,type FROM contents WHERE id=$1 AND status='active'",[contentId]);
  if (!c.rowCount) return catalogNotFound(ctx);

  const session=await adminSession(ctx.from.id);
  const missingCategory=session?.data?.missingCategory || null;
  const missingChecks={
    '720': "NOT EXISTS (SELECT 1 FROM media_variants m WHERE m.content_unit_id=u.id AND m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality))='720p')",
    uzbek: "NOT EXISTS (SELECT 1 FROM media_variants m WHERE m.content_unit_id=u.id AND m.status='available' AND LOWER(BTRIM(m.language))='uzbek')",
    english: "NOT EXISTS (SELECT 1 FROM media_variants m WHERE m.content_unit_id=u.id AND m.status='available' AND LOWER(BTRIM(m.language)) IN ('english','ingliz','inglizcha'))",
    russian: "NOT EXISTS (SELECT 1 FROM media_variants m WHERE m.content_unit_id=u.id AND m.status='available' AND LOWER(BTRIM(m.language)) IN ('russian','rus','ruscha'))",
    lower: "NOT EXISTS (SELECT 1 FROM media_variants m WHERE m.content_unit_id=u.id AND m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality)) IN ('480p','360p'))"
  };
  if (missingCategory && !missingChecks[missingCategory]) {
    return ctx.reply('Yetishmayotgan bo‘lim tanlovi yaroqsiz. /missing ni qayta oching.');
  }
  const filter=missingCategory ? ' AND '+missingChecks[missingCategory] : '';
  const u=await pool.query(
    `SELECT u.id,u.unit_type,u.season_number,u.episode_number,u.part_number,u.title
     FROM content_units u WHERE u.content_id=$1 ${filter}
     ORDER BY u.sort_order,u.id`,
    [contentId]
  );
  if (!u.rowCount) {
    return ctx.reply('✅ Tanlangan til yoki sifat bo‘yicha yetishmayotgan qism qolmagan.',
      Markup.inlineKeyboard([[Markup.button.callback('⬅️ Yetishmayotgan bo‘limga qaytish',missingCategory ? 'missingcat:'+missingCategory+':0' : 'missinghome')]]));
  }
  const pageSize=40;
  const pages=Math.max(1,Math.ceil(u.rows.length/pageSize));
  const current=Math.min(Math.max(0,page),pages-1);
  const rows=u.rows.slice(current*pageSize,(current+1)*pageSize).map(x=>{
    const label=x.unit_type==='episode' ? `S${x.season_number} · E${x.episode_number}${x.title?' — '+x.title:''}`
      : x.unit_type==='movie_part' ? `${x.part_number}-qism${x.title?' — '+x.title:''}` : '🎬 Asosiy film';
    return [Markup.button.callback(label,`uploadunit:${x.id}`)];
  });
  const nav=[];
  if (current>0) nav.push(Markup.button.callback('⬅️ Oldingi',`uploadunits:${contentId}:${current-1}`));
  if (current+1<pages) nav.push(Markup.button.callback('Keyingi ➡️',`uploadunits:${contentId}:${current+1}`));
  if (nav.length) rows.push(nav);
  if (c.rows[0].type==='movie') rows.push([Markup.button.callback('➕ Yangi qism qo‘shish',`uploadaddpart:${contentId}`)]);
  rows.push([Markup.button.callback('❌ Bekor qilish','uploadcancel')]);
  const title=missingCategory ? 'Yetishmayotgan qismni tanlang:' : 'Qism yoki epizodni tanlang:';
  return ctx.reply(title,Markup.inlineKeyboard(rows));
}

bot.action(/^uploadunits:(\d+):(\d+)$/,async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  await ctx.answerCbQuery();
  const s=await adminSession(ctx.from.id);
  if (!s || s.step!=='upload_unit' || Number(s.data.content_id)!==Number(ctx.match[1])) return ctx.reply('Upload jarayoni topilmadi. /upload ni qayta yuboring.');
  return showUploadUnits(ctx,Number(ctx.match[1]),Number(ctx.match[2]));
});
bot.action(/^uploadcontent:(\d+)$/,async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  await ctx.answerCbQuery();
  const id=Number(ctx.match[1]);
  return startUploadForContent(ctx,id);
});
bot.action(/^uploadaddpart:(\d+)$/,async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  await ctx.answerCbQuery();
  const id=Number(ctx.match[1]);
  const c=await pool.query("SELECT id,title,type FROM contents WHERE id=$1 AND status='active'",[id]);
  if (!c.rowCount || c.rows[0].type!=='movie') return ctx.reply('Film topilmadi yoki yangi qism qo‘shib bo‘lmaydi.');
  const currentSession=await adminSession(ctx.from.id);
  await pool.query("UPDATE admin_sessions SET step='add_movie_part',data=$2,updated_at=NOW() WHERE telegram_user_id=$1",
    [ctx.from.id,JSON.stringify({content_id:id,content_title:c.rows[0].title,...(currentSession?.data?.missingCategory?{missingCategory:currentSession.data.missingCategory}:{})})]);
  return ctx.reply(`“${c.rows[0].title}” filmi uchun qism raqamini yuboring. Masalan: 2 yoki 2 Davomi`);
});
bot.action(/^uploadunit:(\d+)$/,async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  await ctx.answerCbQuery();
  const s=await adminSession(ctx.from.id);
  if (!s || s.step!=='upload_unit') return ctx.reply('Upload jarayoni topilmadi. /upload ni qayta yuboring.');
  const unitId=Number(ctx.match[1]);
  const valid=await pool.query("SELECT id FROM content_units WHERE id=$1 AND content_id=$2",[unitId,s.data.content_id]);
  if (!valid.rowCount) return ctx.reply('Qism/epizod topilmadi.');
  const category=s.data.missingCategory;
  const categoryLanguage={720:'Uzbek',uzbek:'Uzbek',english:'English',russian:'Russian',lower:'Uzbek'};
  const language=s.data.language || (category ? categoryLanguage[category] : null);
  if (language) {
    const requiredQuality=category==='720' ? '720p' : null;
    const allowedQualities=category==='lower' ? ['360p','480p'] : null;
    await pool.query(
      "UPDATE admin_sessions SET step='upload_video',data=data || $2::jsonb,updated_at=NOW() WHERE telegram_user_id=$1",
      [ctx.from.id,JSON.stringify({unit_id:unitId,language,requiredQuality,allowedQualities})]
    );
    const languageLabel={Uzbek:'O‘zbekcha',English:'Inglizcha',Russian:'Ruscha',Turkish:'Turkcha'}[language] || language;
    const qualityHint=requiredQuality ? ' Sifat 720p bo‘lishi shart.' : allowedQualities ? ' Sifat 360p yoki 480p bo‘lishi shart.' : '';
    return ctx.reply(`🌐 Til avtomatik tanlandi: ${languageLabel}.${qualityHint} Endi videoni yuboring; sifatini tasdiqlaysiz.`);
  }
  await pool.query("UPDATE admin_sessions SET step='upload_language',data=data || $2::jsonb,updated_at=NOW() WHERE telegram_user_id=$1",
    [ctx.from.id,JSON.stringify({unit_id:unitId})]);
  return ctx.reply('Video tilini tanlang:',Markup.inlineKeyboard([
    [Markup.button.callback('🇺🇿 O‘zbekcha','uploadlang:Uzbek')],
    [Markup.button.callback('🇷🇺 Ruscha','uploadlang:Russian')],
    [Markup.button.callback('🇬🇧 Inglizcha','uploadlang:English')],
    [Markup.button.callback('🇹🇷 Turkcha','uploadlang:Turkish')]
  ]));
});
bot.action(/^uploadlang:(Uzbek|Russian|English|Turkish)$/,async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  await ctx.answerCbQuery();
  const s=await adminSession(ctx.from.id);
  if (!s || s.step!=='upload_language') return ctx.reply('Upload jarayoni topilmadi. /upload ni qayta yuboring.');
  await pool.query("UPDATE admin_sessions SET step='upload_video',data=data || $2::jsonb,updated_at=NOW() WHERE telegram_user_id=$1",
    [ctx.from.id,JSON.stringify({language:ctx.match[1]})]);
  return ctx.reply('Endi videoni video sifatida yuboring (document/fayl ko‘rinishida emas). Bot sifatni aniqlab, sizdan tasdiqlashni so‘raydi.');
});

async function completeUpload(ctx,session,messageId,bytes,metadata={}) {
  const data=session.data;
  if (data.requiredQuality && data.quality!==data.requiredQuality) {
    return ctx.reply(`❌ Bu bo‘lim uchun ${data.requiredQuality} kerak. Aniqlangan sifat: ${data.quality || 'noma’lum'}. Videoni kerakli sifatda yuboring yoki sifatni qayta kiriting.`);
  }
  if (Array.isArray(data.allowedQualities) && !data.allowedQualities.includes(data.quality)) {
    return ctx.reply(`❌ Bu bo‘lim uchun faqat ${data.allowedQualities.join(' yoki ')} qabul qilinadi. Aniqlangan sifat: ${data.quality || 'noma’lum'}.`);
  }
  if (!config.archiveChannelId) return ctx.reply('ARCHIVE_CHANNEL_ID sozlanmagan.');
  const size=Number(bytes || 0);
  const mb=size ? Number((size/1024/1024).toFixed(2)) : null;
  const client=await pool.connect();
  let variantId;
  try {
    await client.query('BEGIN');
    const existing=await client.query(
      "SELECT id,status FROM media_variants WHERE content_unit_id=$1 AND language=$2 AND quality=$3 FOR UPDATE",
      [data.unit_id,data.language,data.quality]
    );
    if (existing.rowCount) {
      if (existing.rows[0].status==='available') {
        await client.query('ROLLBACK');
        return ctx.reply('Bu qismda shu til va sifatdagi video varianti allaqachon mavjud.');
      }
      // Jarayon oldin uzilgan bo‘lsa, shu variant yozuvini qayta ishlatamiz.
      variantId=existing.rows[0].id;
      await client.query(
        "UPDATE media_variants SET status='awaiting_video',source_chat_id=NULL,source_message_id=NULL,updated_at=NOW() WHERE id=$1",
        [variantId]
      );
    } else {
      const uploadCode=await uniqueUploadCode(client);
      const v=await client.query(
        "INSERT INTO media_variants (content_unit_id,upload_code,language,quality,status) VALUES ($1,$2,$3,$4,'awaiting_video') RETURNING id",
        [data.unit_id,uploadCode,data.language,data.quality]
      );
      variantId=v.rows[0].id;
    }
    await client.query('COMMIT');
  } catch(e) {
    await client.query('ROLLBACK');
    throw e;
  } finally { client.release(); }
  try {
    const info=await pool.query(
      `SELECT c.title,c.code,u.unit_type,u.part_number,u.season_number,u.episode_number,u.title AS unit_title,m.upload_code
       FROM media_variants m JOIN content_units u ON u.id=m.content_unit_id
       JOIN contents c ON c.id=u.content_id WHERE m.id=$1`,[variantId]);
    if (!info.rowCount) throw new Error('Video varianti uchun kino ma’lumoti topilmadi.');
    const item=info.rows[0];
    const catalogState=await pool.query(
      `SELECT c.id,c.public_message_id,
         (SELECT COUNT(*)::int FROM media_variants other
          JOIN content_units ou ON ou.id=other.content_unit_id
          WHERE ou.content_id=c.id AND other.status='available' AND other.id<>$2) AS other_available
       FROM contents c JOIN content_units u ON u.content_id=c.id WHERE u.id=$1 LIMIT 1`,
      [data.unit_id,variantId]
    );
    const hadTeaser=Boolean(catalogState.rows[0]?.public_message_id) && Number(catalogState.rows[0]?.other_available||0)===0;
    const unitLabel=item.unit_type==='episode'
      ? `Fasl ${item.season_number} · Epizod ${item.episode_number}${item.unit_title ? ' — '+item.unit_title : ''}`
      : item.unit_type==='movie_part' ? `${item.part_number}-qism${item.unit_title ? ' — '+item.unit_title : ''}`
      : 'Asosiy film';
    const resolution=metadata.width && metadata.height
      ? `${metadata.width}×${metadata.height} (${data.quality})`
      : data.quality;
    const archiveCaption=fitCaptionLines([
      `🎬 <b>${escapeHtml(item.title)}</b>`,
      `🔢 Kino kodi: <code>${escapeHtml(item.code)}</code>`,
      `🆔 Video kodi: <code>${escapeHtml(item.upload_code)}</code>`,
      `📂 ${escapeHtml(unitLabel)}`,
      `🌐 Til: ${escapeHtml(data.language)}`,
      `🎞 Sifat: ${escapeHtml(data.quality)}`,
      `📐 O‘lcham: ${escapeHtml(resolution)}`,
      `⏱ Davomiyligi: ${formatDuration(metadata.duration)}`,
      `📦 Hajmi: ${mb === null ? 'Aniqlanmadi' : mb+' MB'}`,
      metadata.mimeType ? `🗂 Format: ${escapeHtml(metadata.mimeType)}` : null,
      metadata.fileName ? `📄 Fayl: ${escapeHtml(metadata.fileName)}` : null,
      `🎥 FPS: ${metadata.fps ? metadata.fps : 'Telegram metadata’sida mavjud emas'}`
    ],1024);
    const copied=await ctx.telegram.copyMessage(config.archiveChannelId,ctx.chat.id,messageId,{
      caption:archiveCaption,parse_mode:'HTML'
    });
    await pool.query(
      `UPDATE media_variants SET source_chat_id=$1,source_message_id=$2,file_size_bytes=$3,file_size_mb=$4,
       video_width=$5,video_height=$6,duration_seconds=$7,mime_type=$8,file_name=$9,fps=$10,
       status='available',updated_at=NOW() WHERE id=$11`,
      [config.archiveChannelId,copied.message_id,size || null,mb,metadata.width,metadata.height,
       metadata.duration,metadata.mimeType,metadata.fileName,metadata.fps,variantId]);
    const movieContent=await pool.query(
      "SELECT c.id,c.type FROM contents c JOIN content_units u ON u.content_id=c.id WHERE u.id=$1",
      [data.unit_id]
    );
    if (movieContent.rowCount && movieContent.rows[0].type==='movie') {
      await pool.query(
        `UPDATE contents c SET duration_minutes=(
           SELECT CASE WHEN COUNT(*)=0 THEN NULL ELSE CEIL(SUM(unit_duration)::numeric/60)::int END
           FROM (
             SELECT u.id,MAX(m.duration_seconds) AS unit_duration
             FROM content_units u
             JOIN media_variants m ON m.content_unit_id=u.id
             WHERE u.content_id=c.id AND u.unit_type IN ('movie_main','movie_part')
               AND m.status='available' AND m.duration_seconds>0
             GROUP BY u.id
           ) durations
         ) WHERE c.id=$1`,
        [movieContent.rows[0].id]
      );
    }
    await pool.query('DELETE FROM admin_sessions WHERE telegram_user_id=$1',[ctx.from.id]);
    let catalogNote='Katalog kanali yangilandi.';
    if (hadTeaser) {
      const contentId=catalogState.rows[0].id;
      return ctx.reply(`✅ Video muvaffaqiyatli arxivlandi!
🗄️ Video ma’lumotlari bazaga yozildi.
🎬 Kino: ${item.title} · ${item.code}

📢 Katalogdagi “TEZ KUNDA” postini nima qilamiz?`,
        Markup.inlineKeyboard([
          [Markup.button.callback('✏️ Mavjud postni yangilash','catalogchoice:update:'+contentId)],
          [Markup.button.callback('🔄 Eskisini o‘chirib, yangidan joylash','catalogchoice:replace:'+contentId)],
          [Markup.button.callback('🚫 Maqola joylamaslik','catalogchoice:none:'+contentId)],
          [Markup.button.callback('➕ Eskisini qoldirib, yangi maqola joylash','catalogchoice:add:'+contentId)]
        ]));
    }
    try {
      const content=await pool.query('SELECT content_id FROM content_units WHERE id=$1',[data.unit_id]);
      if (content.rowCount) {
        const result=await publishCatalog(content.rows[0].content_id,{auto:true});
        if (result && !result.published) catalogNote='ℹ️ Katalog posti o‘zgartirilmadi: '+result.reason;
      }
    } catch (catalogError) {
      console.error('Catalog publish after admin upload failed:',catalogError);
      catalogNote='⚠️ Video arxivlandi, ammo katalog kanalini yangilashda xatolik: '+(catalogError.description || catalogError.message);
    }
    return ctx.reply(`✅ Video muvaffaqiyatli arxivlandi!\n🗄️ Video ma’lumotlari bazaga muvaffaqiyatli yozildi.\n🎬 Kino: ${item.title} · ${item.code}\n🆔 Video kodi: ${item.upload_code}\n📐 O‘lcham: ${resolution}\n⏱ Davomiyligi: ${formatDuration(metadata.duration)}\n📦 Hajmi: ${mb === null ? 'Aniqlanmadi' : mb+' MB'}\n🌐 Til: ${data.language}\n🎞 Sifat: ${data.quality}\n🎥 FPS: ${metadata.fps || 'Aniqlanmaydi'}\n${catalogNote}`);
  } catch(e) {
    console.error('Admin video upload failed:',e);
    await pool.query("UPDATE media_variants SET status='error',updated_at=NOW() WHERE id=$1",[variantId]);
    return ctx.reply('Videoni arxivlash yoki katalogni yangilashda xatolik: '+(e.description || e.message));
  }
}

async function handleUploadVideo(ctx) {
  if (!isAdmin(ctx)) return;
  const s=await adminSession(ctx.from.id);
  if (!s || !['upload_video','upload_quality'].includes(s.step)) return;
  const msg=ctx.message;
  const file=msg.video || msg.document;
  if (!file || (msg.document && !msg.document.mime_type?.startsWith('video/'))) {
    return ctx.reply('Iltimos, videoni video sifatida yoki video fayl (document) qilib yuboring.');
  }
  const bytes=Number(file.file_size || 0) || null;
  const quality=detectVideoQuality(msg,file);
  // Aniqlash xato bo'lishi mumkin, shuning uchun sifat har doim admin tasdig'idan o'tadi.
  const data={...s.data,quality,pending_message_id:msg.message_id,pending_file_size:bytes,pending_metadata:extractVideoMetadata(msg,file)};
  await pool.query("UPDATE admin_sessions SET step='upload_quality',data=$2,updated_at=NOW() WHERE telegram_user_id=$1",
    [ctx.from.id,JSON.stringify(data)]);
  const id=msg.message_id;
  const rows=[];
  if (quality) rows.push([Markup.button.callback(`✅ Tasdiqlash (${quality})`,`uploadquality:${id}:${quality}`)]);
  rows.push(['360p','480p','720p','1080p'].map(q=>Markup.button.callback(q,`uploadquality:${id}:${q}`)));
  rows.push([Markup.button.callback('❌ Bekor qilish','uploadcancel')]);
  return ctx.reply(
    quality ? `🎞 Bu film ${quality}. Tasdiqlang yoki to‘g‘ri sifatni tanlang:` : '🎞 Sifatni aniqlay olmadim. Tanlang:',
    Markup.inlineKeyboard(rows));
}

bot.action(/^uploadquality:(\d+):(360p|480p|720p|1080p)$/,async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  const [,messageId,quality]=ctx.match;
  const s=await adminSession(ctx.from.id);
  if (!s || s.step!=='upload_quality' || String(s.data.pending_message_id)!==messageId) {
    return ctx.answerCbQuery('Bu tugma eskirgan.',{show_alert:true});
  }
  const {requiredQuality,allowedQualities}=s.data;
  if ((requiredQuality && quality!==requiredQuality) || (Array.isArray(allowedQualities) && !allowedQualities.includes(quality))) {
    return ctx.answerCbQuery(`Bu bo‘lim uchun ${requiredQuality || allowedQualities.join(' yoki ')} kerak.`,{show_alert:true});
  }
  // Tugma ikki marta bosilsa, video faqat bir marta saqlanadi.
  const claimed=await pool.query(
    "UPDATE admin_sessions SET step='upload_video',data=data || $2::jsonb,updated_at=NOW() WHERE telegram_user_id=$1 AND step='upload_quality' AND data->>'pending_message_id'=$3 RETURNING data",
    [ctx.from.id,JSON.stringify({quality}),messageId]);
  if (!claimed.rowCount) return ctx.answerCbQuery('Allaqachon saqlanmoqda.');
  await ctx.answerCbQuery(`Tanlandi: ${quality}`);
  await ctx.editMessageText(`🎞 Sifat: ${quality} ✅`).catch(()=>{});
  const data=claimed.rows[0].data;
  return completeUpload(ctx,{...s,data},Number(messageId),data.pending_file_size || null,data.pending_metadata || {});
});

// Telegram video va video-fayl xabarlarini upload jarayoniga ulash.
// Bu handlerlar bo'lmasa, yuqoridagi funksiya hech qachon chaqirilmaydi.
bot.on('video',handleUploadVideo);
bot.on('document',handleUploadVideo);



  async function handleUploadText(ctx,s,value) {
    const d={...s.data};
      if (s.step==='add_movie_part') {
        const match=value.match(/^(\d{1,3})(?:\s+(.+))?$/);
        if (!match || Number(match[1])<1) return ctx.reply('Qism raqamini yuboring. Masalan: 2 yoki 2 Davomi');
        const contentId=Number(d.content_id), partNumber=Number(match[1]), partTitle=match[2]?.trim() || null;
        const client=await pool.connect();
        try {
          await client.query('BEGIN');
          await client.query('SELECT pg_advisory_xact_lock($1)',[contentId]);
          const duplicate=await client.query("SELECT id FROM content_units WHERE content_id=$1 AND unit_type='movie_part' AND part_number=$2",[contentId,partNumber]);
          if (duplicate.rowCount) {
            await client.query('ROLLBACK');
            return ctx.reply('Bu qism avval qo‘shilgan. Boshqa qism raqamini kiriting.');
          }
          await client.query("INSERT INTO content_units (content_id,unit_type,part_number,title,sort_order) VALUES ($1,'movie_part',$2,$3,$2)",[contentId,partNumber,partTitle]);
          await client.query("UPDATE admin_sessions SET step='upload_unit',data=$2,updated_at=NOW() WHERE telegram_user_id=$1",[ctx.from.id,JSON.stringify({content_id:contentId,content_title:d.content_title,...(d.missingCategory?{missingCategory:d.missingCategory}:{})})]);
          await client.query('COMMIT');
        } catch(error) {
          await client.query('ROLLBACK');
          console.error('Movie part creation failed:',error);
          return ctx.reply('Qismni bazaga saqlashda xatolik yuz berdi. Qayta urinib ko‘ring.');
        } finally { client.release(); }
        await ctx.reply(`✅ ${partNumber}-qism bazaga muvaffaqiyatli qo‘shildi.`);
        return showUploadUnits(ctx,contentId);
      }
      if (s.step==='upload_quality') {
        if (!/^\d{3,4}p?$/i.test(value)) return ctx.reply('Sifatni 480p, 720p yoki 1080p ko‘rinishida yuboring.');
        const requestedQuality=Number(value.toLowerCase().replace(/p$/,''));
        d.quality=(requestedQuality<360 ? 360 : requestedQuality)+'p';
        await pool.query("UPDATE admin_sessions SET step='upload_video',data=$2,updated_at=NOW() WHERE telegram_user_id=$1",
          [ctx.from.id,JSON.stringify(d)]);
        if (d.pending_message_id) return completeUpload(ctx,{...s,data:d},Number(d.pending_message_id),d.pending_file_size || null,d.pending_metadata || {});
        return ctx.reply(`✅ Tanlandi: ${d.quality}. Endi videoni yuboring. Caption yoki kod kerak emas.`);
      }

    return undefined;
  }
  return { showUploadContents, startUploadForContent, showUploadUnits, completeUpload, handleUploadVideo, handleUploadText };
};
