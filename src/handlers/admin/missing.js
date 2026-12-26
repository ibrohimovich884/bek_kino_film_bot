// Yetishmayotgan poster, metadata va video variantlarini boshqarish.
module.exports = function registerAdminMissingHandlers({ bot, pool, Markup, adminSession, isAdmin, publishCatalog, startUploadForContent, slugify }) {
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
    const [counts,posterCount,noVideoCount]=await Promise.all([
      Promise.all(Object.entries(filters).map(async ([key,item])=>{
        const r=await pool.query(`${base} SELECT COUNT(*)::int AS n FROM movie_flags WHERE unit_count>0 AND ${item.sql}`);
        return [key,r.rows[0].n,item.label];
      })),
      pool.query("SELECT COUNT(*)::int AS n FROM contents WHERE status IN ('draft','active') AND (status='draft' OR poster_file_id IS NULL OR (year IS NULL AND NOT (COALESCE(metadata_skipped,'{}'::jsonb) ? 'year')) OR (country IS NULL AND NOT (COALESCE(metadata_skipped,'{}'::jsonb) ? 'country')) OR (age_rating IS NULL AND NOT (COALESCE(metadata_skipped,'{}'::jsonb) ? 'age_rating')) OR (studio IS NULL AND NOT (COALESCE(metadata_skipped,'{}'::jsonb) ? 'studio')) OR (NOT EXISTS (SELECT 1 FROM content_categories cc WHERE cc.content_id=contents.id) AND NOT (COALESCE(metadata_skipped,'{}'::jsonb) ? 'categories')))"),
      pool.query("SELECT COUNT(*)::int AS n FROM contents c WHERE c.status='active' AND c.public_message_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM media_variants m JOIN content_units u ON u.id=m.content_unit_id WHERE u.content_id=c.id AND m.status='available')")
    ]);
    const countMap=Object.fromEntries(counts.map(([key,n,label])=>[key,{n,label}]));
    return ctx.reply('🎯 <b>Yetishmayotgan qismlar</b>\\nKerakli bo‘limni tanlang:',{parse_mode:'HTML',...Markup.inlineKeyboard([
      [Markup.button.callback(`⏳ Video hali yuklanmagan · ${noVideoCount.rows[0].n}`,'missingcat:novideo:0')],
      [Markup.button.callback(`🖼 Poster / ma’lumot yetishmaydi · ${posterCount.rows[0].n}`,'missingcat:poster:0')],
      [Markup.button.callback(`🎞 720p yetishmaydi · ${countMap['720'].n}`,'missingcat:720:0')],
      [Markup.button.callback(`🇺🇿 O‘zbek tili yetishmaydi · ${countMap.uzbek.n}`,'missingcat:uzbek:0')],
      [Markup.button.callback(`🇬🇧 Ingliz tili yetishmaydi · ${countMap.english.n}`,'missingcat:english:0')],
      [Markup.button.callback(`🇷🇺 Rus tili yetishmaydi · ${countMap.russian.n}`,'missingcat:russian:0')],
      [Markup.button.callback(`📼 480p / 360p yetishmaydi · ${countMap.lower.n}`,'missingcat:lower:0')],
      [Markup.button.callback('⬅️ Admin menyusi','admin:commands')]
    ])});
  }
  if (category==='novideo') {
    const whereSql="c.status='active' AND c.public_message_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM media_variants m JOIN content_units u ON u.id=m.content_unit_id WHERE u.content_id=c.id AND m.status='available')";
    const pageSize=20,offset=Math.max(0,page)*pageSize;
    const [items,total]=await Promise.all([
      pool.query("SELECT c.id,c.title,c.code FROM contents c WHERE "+whereSql+" ORDER BY c.created_at DESC LIMIT $1 OFFSET $2",[pageSize,offset]),
      pool.query("SELECT COUNT(*)::int AS total FROM contents c WHERE "+whereSql)
    ]);
    const count=total.rows[0].total,pages=Math.max(1,Math.ceil(count/pageSize));
    if(!items.rowCount) return ctx.reply('✅ Video hali yuklanmagan, lekin “TEZ KUNDA” posti chiqarilgan kino yo‘q.',Markup.inlineKeyboard([[Markup.button.callback('⬅️ Bo‘limlarga qaytish','missinghome')]]));
    const rows=items.rows.map(x=>[Markup.button.callback(`🎬 ${x.title} · ${x.code}`,`missingnovideo:${x.id}`)]);
    const nav=[];
    if(page>0) nav.push(Markup.button.callback('⬅️ Oldingi',`missingcat:novideo:${page-1}`));
    if((page+1)*pageSize<count) nav.push(Markup.button.callback('Keyingi ➡️',`missingcat:novideo:${page+1}`));
    if(nav.length) rows.push(nav);
    rows.push([Markup.button.callback('⬅️ Bo‘limlarga qaytish','missinghome')]);
    return ctx.reply(`⏳ <b>Video hali yuklanmagan kinolar</b> · ${page+1}/${pages}\\nJami: ${count} ta\\n\\n“TEZ KUNDA” posti bor, ammo arxivda hali birorta video varianti yo‘q. Kinoni tanlab video yuklashni boshlang.`,{parse_mode:'HTML',...Markup.inlineKeyboard(rows)});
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
bot.action(/^missingcat:(novideo|poster|720|uzbek|english|russian|lower):(\d+)$/,async ctx=>{ if(!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true}); await ctx.answerCbQuery(); return showMissingVersions(ctx,ctx.match[1],Number(ctx.match[2])); });
bot.action(/^missingnovideo:(\d+)$/,async ctx=>{
  if(!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  await ctx.answerCbQuery();
  return startUploadForContent(ctx,Number(ctx.match[1]));
});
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

  async function handleMissingText(ctx,s,value) {
    const d={...s.data};
      if (s.step==='missing_year' || s.step==='missing_country' || s.step==='missing_categories' || s.step==='missing_age_rating' || s.step==='missing_studio') {
        const contentId=Number(d.content_id);
        const field=s.step.replace('missing_','');
        if (field==='year') {
          if (!/^\d{4}$/.test(value)) return ctx.reply('Yilni 4 xonali raqamda yuboring.');
          await pool.query('UPDATE contents SET year=$1,updated_at=NOW() WHERE id=$2',[Number(value),contentId]);
        } else if (field==='country') {
          if (value.length>150) return ctx.reply('Davlat nomi 150 belgidan oshmasin.');
          await pool.query('UPDATE contents SET country=$1,updated_at=NOW() WHERE id=$2',[value,contentId]);
        } else if (field==='categories') {
          const names=[...new Set(value.split(/[,;]/).map(x=>x.trim()).filter(Boolean))];
          if (names.some(x=>x.length>150)) return ctx.reply('Janr nomi 150 belgidan oshmasin.');
          for (const name of names) {
            const cat=await pool.query('INSERT INTO categories (name,slug) VALUES ($1,$2) ON CONFLICT (name) DO UPDATE SET name=EXCLUDED.name RETURNING id',[name,slugify(name)]);
            await pool.query('INSERT INTO content_categories (content_id,category_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',[contentId,cat.rows[0].id]);
          }
        } else if (field==='age_rating') {
          if (!value || value.length>10) return ctx.reply('Yosh chegarasi 10 belgidan oshmasin.');
          await pool.query('UPDATE contents SET age_rating=$1,updated_at=NOW() WHERE id=$2',[value,contentId]);
        } else if (field==='studio') {
          if (!value || value.length>150) return ctx.reply('Studiya nomi 1–150 belgi bo‘lsin.');
          await pool.query('UPDATE contents SET studio=$1,updated_at=NOW() WHERE id=$2',[value,contentId]);
        }
        return continueMissingCompletion(ctx,contentId);
      }

    return undefined;
  }
  async function handleMissingPhoto(ctx,s) {
    if (!s || s.step!=='missing_poster') return undefined;
    const contentId=Number(s.data.content_id);
    await pool.query('UPDATE contents SET poster_file_id=$1,updated_at=NOW() WHERE id=$2',[ctx.message.photo.at(-1).file_id,contentId]);
    await ctx.reply('✅ Poster saqlandi. Endi yetishmayotgan ma’lumotlarni tekshiramiz.');
    return continueMissingCompletion(ctx,contentId);
  }

  return { showMissingVersions, continueMissingCompletion, handleMissingText, handleMissingPhoto };
};
