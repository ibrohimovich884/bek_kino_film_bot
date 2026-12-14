function registerContentHandlers({
  bot, isAdmin, pool, adminSession, config, Markup, homeKeyboard,
  catalogNotFound, publishCatalog, uniqueUploadCode,
  detectVideoQuality, extractVideoMetadata, escapeHtml, fitCaptionLines, formatDuration
}) {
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
async function showMissingPosterList(ctx,page=0) {
  const pageSize=20,offset=Math.max(0,page)*pageSize;
  const [items,total]=await Promise.all([
    pool.query("SELECT id,title,code,type,poster_file_id FROM contents WHERE status IN ('draft','active') AND (status='draft' OR poster_file_id IS NULL OR (year IS NULL AND NOT (COALESCE(metadata_skipped,'{}'::jsonb) ? 'year')) OR (country IS NULL AND NOT (COALESCE(metadata_skipped,'{}'::jsonb) ? 'country')) OR (age_rating IS NULL AND NOT (COALESCE(metadata_skipped,'{}'::jsonb) ? 'age_rating')) OR (studio IS NULL AND NOT (COALESCE(metadata_skipped,'{}'::jsonb) ? 'studio')) OR (NOT EXISTS (SELECT 1 FROM content_categories cc WHERE cc.content_id=contents.id) AND NOT (COALESCE(metadata_skipped,'{}'::jsonb) ? 'categories'))) ORDER BY created_at DESC LIMIT $1 OFFSET $2",[pageSize,offset]),
    pool.query("SELECT COUNT(*)::int AS total FROM contents WHERE status IN ('draft','active') AND (status='draft' OR poster_file_id IS NULL OR (year IS NULL AND NOT (COALESCE(metadata_skipped,'{}'::jsonb) ? 'year')) OR (country IS NULL AND NOT (COALESCE(metadata_skipped,'{}'::jsonb) ? 'country')) OR (age_rating IS NULL AND NOT (COALESCE(metadata_skipped,'{}'::jsonb) ? 'age_rating')) OR (studio IS NULL AND NOT (COALESCE(metadata_skipped,'{}'::jsonb) ? 'studio')) OR (NOT EXISTS (SELECT 1 FROM content_categories cc WHERE cc.content_id=contents.id) AND NOT (COALESCE(metadata_skipped,'{}'::jsonb) ? 'categories')))")
  ]);
  const count=total.rows[0].total,pages=Math.max(1,Math.ceil(count/pageSize));
  if(!items.rowCount) return ctx.reply('✅ Poster yoki ma’lumot yetishmayotgan qoralama yo‘q.',Markup.inlineKeyboard([[Markup.button.callback('⬅️ Bo‘limlarga qaytish','missinghome')]]));
  const rows=items.rows.map(x=>[Markup.button.callback(`${x.type==='series'?'📺':'🎬'} ${x.title} · ${x.code}`,`missingposteropen:${x.id}`)]);
  const nav=[];
  if(page>0) nav.push(Markup.button.callback('⬅️ Oldingi',`missingcat:poster:${page-1}`));
  if((page+1)*pageSize<count) nav.push(Markup.button.callback('Keyingi ➡️',`missingcat:poster:${page+1}`));
  if(nav.length) rows.push(nav);
  rows.push([Markup.button.callback('⬅️ Bo‘limlarga qaytish','missinghome')]);
  return ctx.reply(`🖼 <b>Poster / ma’lumot yetishmayotganlar</b> · ${page+1}/${pages}\nJami: ${count} ta\n\nKinoni tanlang: poster yuklang, so‘ng mavjud bo‘lmagan ma’lumotlarni to‘ldiring. Tayyor bo‘lgach katalogga chiqariladi.`,{parse_mode:'HTML',...Markup.inlineKeyboard(rows)});
}
async function continueMissingCompletion(ctx,contentId) {
  const r=await pool.query(`SELECT c.id,c.title,c.type,c.poster_file_id,c.year,c.country,c.age_rating,c.studio,c.metadata_skipped,
    EXISTS(SELECT 1 FROM content_categories cc WHERE cc.content_id=c.id) AS has_categories
    FROM contents c WHERE c.id=$1 AND c.status IN ('draft','active')`,[contentId]);
  if(!r.rowCount) return ctx.reply('Kontent topilmadi.');
  const c=r.rows[0],s=await adminSession(ctx.from.id),skipped=[...new Set([...Object.keys(c.metadata_skipped||{}),...(s?.data?.skipped||[])])];
  const ask=async(step,prompt)=>{
    await pool.query("UPDATE admin_sessions SET step=$2,data=$3,updated_at=NOW() WHERE telegram_user_id=$1",[ctx.from.id,step,JSON.stringify({content_id:contentId,skipped})]);
    return ctx.reply(prompt,Markup.inlineKeyboard([[Markup.button.callback('⏭ O‘tkazib yuborish','missingcomplete:skip')]]));
  };
  if(!c.poster_file_id) {
    await pool.query("UPDATE admin_sessions SET step='missing_poster',data=$2,updated_at=NOW() WHERE telegram_user_id=$1",[ctx.from.id,JSON.stringify({content_id:contentId,skipped})]);
    return ctx.reply(`🖼 “${c.title}” uchun poster rasmini yuboring. Poster majburiy.`);
  }
  if(c.year===null && !skipped.includes('year')) return ask('missing_year',`📅 “${c.title}” — chiqarilgan yilini yuboring (masalan 2024).`);
  if(!c.country && !skipped.includes('country')) return ask('missing_country',`🌍 “${c.title}” — ishlab chiqarilgan davlat(lar)ni yuboring. Bir nechtasini vergul bilan ajrating.`);
  if(!c.has_categories && !skipped.includes('categories')) return ask('missing_categories',`🎭 “${c.title}” — janrlarini vergul bilan yuboring (masalan: Jangari, Drama).`);
  if(!c.age_rating && !skipped.includes('age_rating')) return ask('missing_age_rating',`🔞 “${c.title}” — yosh chegarasini yuboring (masalan 12+, 16+ yoki PG-13).`);
  if(!c.studio && !skipped.includes('studio')) return ask('missing_studio',`🏢 “${c.title}” — kinostudiyasini yuboring.`);
  await pool.query("UPDATE contents SET status='active',updated_at=NOW() WHERE id=$1",[contentId]);
  if(c.type==='movie') await pool.query("INSERT INTO content_units (content_id,unit_type,sort_order) SELECT $1,'movie_main',1 WHERE NOT EXISTS (SELECT 1 FROM content_units WHERE content_id=$1)",[contentId]);
  await pool.query('DELETE FROM admin_sessions WHERE telegram_user_id=$1',[ctx.from.id]);
  let note='';
  try {
    const published=await publishCatalog(contentId);
    note=published.published?'\n📢 Katalog/reklama kanaliga chiqarildi.':`\n⚠️ Katalogga chiqarilmadi: ${published.reason}`;
  } catch(error) {
    console.error('Catalog publish after missing metadata completion failed:',error);
    if (error.code === 'POSTER_FILE_ID_INVALID') {
      await pool.query(
        "INSERT INTO admin_sessions (telegram_user_id,step,data) VALUES ($1,'missing_poster',$2) ON CONFLICT (telegram_user_id) DO UPDATE SET step='missing_poster',data=EXCLUDED.data,updated_at=NOW()",
        [ctx.from.id,JSON.stringify({content_id:contentId})]
      );
      return ctx.reply(`⚠️ Posterning Telegram identifikatori yaroqsiz ekan. Eski poster IDsi tozalandi.\n🖼 “${c.title}” uchun yangi poster rasmini yuboring:`);
    }
    note='\n⚠️ Ma’lumotlar saqlandi, lekin katalog kanaliga yuborishda xatolik: '+(error.description||error.message);
  }
  const uploadHint=c.type==='series' ? `📺 Endi birinchi epizodni yarating: /addunit ${(await pool.query('SELECT code FROM contents WHERE id=$1',[contentId])).rows[0].code} episode 1 1. So‘ng /upload orqali video yuklang.` : '📤 Endi /upload bo‘limida kino ro‘yxatda ko‘rinadi.';
  return ctx.reply(`✅ “${c.title}” tayyor. Poster va mavjud ma’lumotlar saqlandi.${note}\n${uploadHint}`);
}
async function showMissingVersions(ctx,category=null,page=0) {
  if (!isAdmin(ctx)) return ctx.reply('Ruxsat yo‘q.');
  if (category==='poster') return showMissingPosterList(ctx,page);
  const base = `WITH unit_flags AS (
    SELECT u.id,u.content_id,
      BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality))='720p') AS has_720,
      BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek') AS has_uzbek,
      BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language)) IN ('english','ingliz','inglizcha')) AS has_english,
      BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language)) IN ('russian','rus','ruscha')) AS has_russian,
      BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality)) IN ('480p','360p')) AS has_lower
    FROM content_units u LEFT JOIN media_variants m ON m.content_unit_id=u.id
    WHERE u.unit_type IN ('movie_main','movie_part') GROUP BY u.id,u.content_id
  ), movie_flags AS (
    SELECT c.id,c.title,c.code,BOOL_AND(COALESCE(f.has_720,FALSE)) AS all_720,
      BOOL_AND(COALESCE(f.has_uzbek,FALSE)) AS all_uzbek,
      BOOL_AND(COALESCE(f.has_english,FALSE)) AS all_english,
      BOOL_AND(COALESCE(f.has_russian,FALSE)) AS all_russian,
      BOOL_AND(COALESCE(f.has_lower,FALSE)) AS all_lower,COUNT(f.id)::int AS unit_count
    FROM contents c JOIN unit_flags f ON f.content_id=c.id
    WHERE c.status='active' AND c.type='movie' GROUP BY c.id
  )`;
  const filters={
    '720':{sql:'NOT all_720',label:'720p',language:'Uzbek'},
    uzbek:{sql:'NOT all_uzbek',label:'O‘zbek tili',language:'Uzbek'},
    english:{sql:'NOT all_english',label:'Ingliz tili',language:'English'},
    russian:{sql:'NOT all_russian',label:'Rus tili',language:'Russian'},
    lower:{sql:'NOT all_lower',label:'480p / 360p',language:'Uzbek'}
  };
  if (!category) {
    const [counts,posterCount]=await Promise.all([Promise.all(Object.entries(filters).map(async ([key,item])=>{
      const r=await pool.query(`${base} SELECT COUNT(*)::int AS n FROM movie_flags WHERE unit_count>0 AND ${item.sql}`);
      return [key,r.rows[0].n,item.label];
    })),pool.query("SELECT COUNT(*)::int AS n FROM contents WHERE status IN ('draft','active') AND (status='draft' OR poster_file_id IS NULL OR (year IS NULL AND NOT (COALESCE(metadata_skipped,'{}'::jsonb) ? 'year')) OR (country IS NULL AND NOT (COALESCE(metadata_skipped,'{}'::jsonb) ? 'country')) OR (age_rating IS NULL AND NOT (COALESCE(metadata_skipped,'{}'::jsonb) ? 'age_rating')) OR (studio IS NULL AND NOT (COALESCE(metadata_skipped,'{}'::jsonb) ? 'studio')) OR (NOT EXISTS (SELECT 1 FROM content_categories cc WHERE cc.content_id=contents.id) AND NOT (COALESCE(metadata_skipped,'{}'::jsonb) ? 'categories')))")]);
    const countMap=Object.fromEntries(counts.map(([key,n,label])=>[key,{n,label}]));
    return ctx.reply('🎯 <b>Yetishmayotgan qismlar</b>\\nKerakli bo‘limni tanlang:',{parse_mode:'HTML',...Markup.inlineKeyboard([
      [Markup.button.callback(`🖼 Poster / ma’lumot yetishmaydi · ${posterCount.rows[0].n}`,'missingcat:poster:0')],
      [Markup.button.callback(`🎞 720p yetishmaydi · ${countMap['720'].n}`,'missingcat:720:0')],
      [Markup.button.callback(`🇺🇿 O‘zbek tili yetishmaydi · ${countMap.uzbek.n}`,'missingcat:uzbek:0')],
      [Markup.button.callback(`🇬🇧 Ingliz tili yetishmaydi · ${countMap.english.n}`,'missingcat:english:0')],
      [Markup.button.callback(`🇷🇺 Rus tili yetishmaydi · ${countMap.russian.n}`,'missingcat:russian:0')],
      [Markup.button.callback(`📼 480p / 360p yetishmaydi · ${countMap.lower.n}`,'missingcat:lower:0')],
      [Markup.button.callback('⬅️ Admin menyusi','admin:commands')]
    ])});
  }
  const selected=filters[category];
  if (!selected) return ctx.reply('Bo‘lim topilmadi.');
  const pageSize=20,offset=Math.max(0,page)*pageSize;
  const [items,total] = await Promise.all([
    pool.query(`${base} SELECT id,title,code FROM movie_flags WHERE unit_count>0 AND ${selected.sql} ORDER BY title LIMIT $1 OFFSET $2`,[pageSize,offset]),
    pool.query(`${base} SELECT COUNT(*)::int AS total FROM movie_flags WHERE unit_count>0 AND ${selected.sql}`)
  ]);
  const count=total.rows[0].total,pages=Math.max(1,Math.ceil(count/pageSize));
  if (!items.rowCount) return ctx.reply(`✅ “${selected.label}” bo‘yicha yetishmayotgan kino yo‘q.`,Markup.inlineKeyboard([
    [Markup.button.callback('⬅️ Bo‘limlarga qaytish','missinghome')],
    [Markup.button.callback('⬅️ Admin menyusi','admin:commands')]
  ]));
  const rows=items.rows.map(x=>[Markup.button.callback(`🎬 ${x.title} · ${x.code}`,`missingupload:${category}:${x.id}`)]);
  const nav=[];
  if(page>0) nav.push(Markup.button.callback('⬅️ Oldingi',`missingcat:${category}:${page-1}`));
  if((page+1)*pageSize<count) nav.push(Markup.button.callback('Keyingi ➡️',`missingcat:${category}:${page+1}`));
  if(nav.length) rows.push(nav);
  rows.push([Markup.button.callback('⬅️ Bo‘limlarga qaytish','missinghome')],[Markup.button.callback('📤 Barcha kinolar','admin:upload')]);
  return ctx.reply(`🎯 <b>${selected.label} yetishmayotgan kinolar</b> · ${page+1}/${pages}\\nJami: ${count} ta kino\\n\\nKino nomini bossangiz, shu til uchun video yuklash boshlanadi.`,{parse_mode:'HTML',...Markup.inlineKeyboard(rows)});
}
bot.command('missing',async ctx=>{ if(!isAdmin(ctx)) return ctx.reply('Ruxsat yo‘q.'); return showMissingVersions(ctx); });
bot.action('admin:missing',async ctx=>{ if(!isAdmin(ctx)) return ctx.answerCbQuery('Avval /admin orqali kiring.',{show_alert:true}); await ctx.answerCbQuery(); return showMissingVersions(ctx); });
bot.action('missinghome',async ctx=>{ if(!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true}); await ctx.answerCbQuery(); return showMissingVersions(ctx); });
bot.action(/^missingcat:(poster|720|uzbek|english|russian|lower):(\d+)$/,async ctx=>{ if(!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true}); await ctx.answerCbQuery(); return showMissingVersions(ctx,ctx.match[1],Number(ctx.match[2])); });
bot.action(/^missingposteropen:(\d+)$/,async ctx=>{
  if(!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  await ctx.answerCbQuery();
  const contentId=Number(ctx.match[1]);
  const r=await pool.query("SELECT id,title,poster_file_id FROM contents WHERE id=$1 AND status IN ('draft','active')",[contentId]);
  if(!r.rowCount) return ctx.reply('Kino topilmadi yoki faol emas.');
  await pool.query("INSERT INTO admin_sessions (telegram_user_id,step,data) VALUES ($1,'missing_poster',$2) ON CONFLICT (telegram_user_id) DO UPDATE SET step='missing_poster',data=EXCLUDED.data,updated_at=NOW()",[ctx.from.id,JSON.stringify({content_id:contentId})]);
  if(!r.rows[0].poster_file_id) return ctx.reply(`🖼 “${r.rows[0].title}” uchun poster rasmini yuboring. Poster majburiy.`);
  return continueMissingCompletion(ctx,contentId);
});
bot.action('missingcomplete:skip',async ctx=>{
  if(!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  const s=await adminSession(ctx.from.id);
  if(!s || !['missing_year','missing_country','missing_categories','missing_age_rating','missing_studio'].includes(s.step)) return ctx.answerCbQuery('Faol to‘ldirish bosqichi yo‘q.',{show_alert:true});
  const field=s.step.replace('missing_','');
  const skipped=[...new Set([...(s.data.skipped||[]),field])];
  await pool.query("UPDATE contents SET metadata_skipped=COALESCE(metadata_skipped,'{}'::jsonb) || $2::jsonb,updated_at=NOW() WHERE id=$1",[Number(s.data.content_id),JSON.stringify({[field]:true})]);
  await pool.query('UPDATE admin_sessions SET data=$2,updated_at=NOW() WHERE telegram_user_id=$1',[ctx.from.id,JSON.stringify({...s.data,skipped})]);
  await ctx.answerCbQuery('O‘tkazib yuborildi');
  return continueMissingCompletion(ctx,Number(s.data.content_id));
});
bot.action(/^missingupload:(720|uzbek|english|russian|lower):(\d+)$/,async ctx=>{
  if(!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  await ctx.answerCbQuery();
  return startUploadForContent(ctx,Number(ctx.match[2]),ctx.match[1]);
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
async function showUploadUnits(ctx,contentId) {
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
  const rows=u.rows.map(x=>{
    const label=x.unit_type==='episode' ? `S${x.season_number} · E${x.episode_number}${x.title?' — '+x.title:''}`
      : x.unit_type==='movie_part' ? `${x.part_number}-qism${x.title?' — '+x.title:''}` : '🎬 Asosiy film';
    return [Markup.button.callback(label,`uploadunit:${x.id}`)];
  });
  if (c.rows[0].type==='movie') rows.push([Markup.button.callback('➕ Yangi qism qo‘shish',`uploadaddpart:${contentId}`)]);
  rows.push([Markup.button.callback('❌ Bekor qilish','uploadcancel')]);
  const title=missingCategory ? 'Yetishmayotgan qismni tanlang:' : 'Qism yoki epizodni tanlang:';
  return ctx.reply(title,Markup.inlineKeyboard(rows));
}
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
    return ctx.reply(`🌐 Til avtomatik tanlandi: ${languageLabel}.${qualityHint} Endi videoni yuboring; sifatini bot aniqlaydi.`);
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
  return ctx.reply('Endi videoni video sifatida yuboring (document/fayl ko‘rinishida emas). Bot sifat va davomiylikni Telegram ma’lumotlaridan avtomatik aniqlaydi; sifatni aniqlay olmasa, sizdan so‘raydi.');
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
      ? `${metadata.width}×${metadata.height} (${Math.max(360,Math.min(metadata.width,metadata.height))}p)`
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
          [Markup.button.callback('➕ Eskisini saqlab, yangi post qo‘shish','catalogchoice:add:'+contentId)]
        ]));
    }
    try {
      const content=await pool.query('SELECT content_id FROM content_units WHERE id=$1',[data.unit_id]);
      if (content.rowCount) await publishCatalog(content.rows[0].content_id);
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
  if (!quality) {
    const data={...s.data,pending_message_id:msg.message_id,pending_file_size:bytes,pending_metadata:extractVideoMetadata(msg,file)};
    await pool.query("UPDATE admin_sessions SET step='upload_quality',data=$2,updated_at=NOW() WHERE telegram_user_id=$1",
      [ctx.from.id,JSON.stringify(data)]);
    return ctx.reply('Videoning sifatini avtomatik aniqlay olmadim. Sifatini yuboring (masalan: 480p, 720p, 1080p). Videoni qayta yuborishingiz shart emas.');
  }
  const data={...s.data,quality};
  await pool.query("UPDATE admin_sessions SET step='upload_video',data=$2,updated_at=NOW() WHERE telegram_user_id=$1",
    [ctx.from.id,JSON.stringify(data)]);
  return completeUpload(ctx,{...s,data},msg.message_id,bytes,extractVideoMetadata(msg,file));
}

// Telegram video va video-fayl xabarlarini upload jarayoniga ulash.
// Bu handlerlar bo'lmasa, yuqoridagi funksiya hech qachon chaqirilmaydi.
bot.on('video',handleUploadVideo);
bot.on('document',handleUploadVideo);
  return { showUploadContents };
}

module.exports = { registerContentHandlers };
