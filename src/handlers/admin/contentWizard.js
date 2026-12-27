// Kino va serial yaratish, metadata wizard hamda qism/epizod qo‘shish.
module.exports = function registerAdminContentWizard({ bot, pool, Markup, adminSession, isAdmin, uniqueContentId, slugify, publishCatalog }) {
const ADD_PICKERS = {
  country: { title: '🌍 Davlat(lar)ni tanlang', defaults: ['AQSH','Buyuk Britaniya','Rossiya','Janubiy Koreya','Yaponiya','Turkiya','Hindiston','Xitoy','O‘zbekiston'] },
  categories: { title: '🎭 Janrlarni tanlang', defaults: ['Jangari','Komediya','Drama','Fantastika','Sarguzasht','Triller','Qo‘rqinchli','Melodrama','Detektiv','Kriminal','Oilaviy','Tarixiy','Animatsiya','Romantik'] },
  studio: { title: '🎬 Kinostudiyani tanlang', defaults: ['Warner Bros.','Universal Pictures','Walt Disney Pictures','Paramount Pictures','Sony Pictures','20th Century Studios','Marvel Studios','Netflix'] }
};
async function getAddPickerOptions(field) {
  if(field==='categories') {
    const r=await pool.query('SELECT name FROM categories ORDER BY name LIMIT 30');
    return [...new Set([...r.rows.map(x=>x.name),...ADD_PICKERS.categories.defaults])].slice(0,30);
  }
  if(field==='studio') {
    const r=await pool.query("SELECT DISTINCT studio AS value FROM contents WHERE studio IS NOT NULL AND BTRIM(studio)<>'' ORDER BY studio LIMIT 20");
    return [...new Set([...r.rows.map(x=>x.value),...ADD_PICKERS.studio.defaults])].slice(0,25);
  }
  const r=await pool.query("SELECT DISTINCT BTRIM(country_value) AS value FROM contents, LATERAL UNNEST(STRING_TO_ARRAY(COALESCE(country,''), ',')) AS country_values(country_value) WHERE BTRIM(country_value)<>'' ORDER BY value LIMIT 20");
  return [...new Set([...r.rows.map(x=>x.value),...ADD_PICKERS.country.defaults])].slice(0,25);
}
function addPickerKeyboard(field,options,selected) {
  const rows=[];
  for(let i=0;i<options.length;i+=2) rows.push(options.slice(i,i+2).map((name,j)=>{
    const index=i+j; return Markup.button.callback((selected.includes(name)?'✅ ':'▫️ ')+name,'addpick:'+field+':'+index);
  }));
  rows.push([Markup.button.callback('✍️ Qo‘lda kiritish','addpickmanual:'+field)]);
  rows.push([Markup.button.callback('⏭ O‘tkazib yuborish','addpickskip:'+field)]);
  rows.push([Markup.button.callback('✅ Tanlovni tasdiqlash','addpickdone:'+field)]);
  return Markup.inlineKeyboard(rows);
}
async function showAddPicker(ctx,field) {
  const s=await adminSession(ctx.from.id); if(!s) return ctx.reply('Admin jarayoni topilmadi.');
  const options=await getAddPickerOptions(field);
  const key=field==='country'?'countries':field==='categories'?'categories':'studios';
  const selected=s.data[key]||[];
  const d={...s.data,_pickerOptions:options};
  await pool.query('UPDATE admin_sessions SET step=$2,data=$3,updated_at=NOW() WHERE telegram_user_id=$1',[ctx.from.id,field,JSON.stringify(d)]);
  return ctx.reply(ADD_PICKERS[field].title+'\nBir nechta variantni tanlang:',addPickerKeyboard(field,options,selected));
}
async function continueAddPicker(ctx,field,d) {
  delete d._pickerOptions;
  if(field==='country') {
    await pool.query("UPDATE admin_sessions SET step='categories',data=$2,updated_at=NOW() WHERE telegram_user_id=$1",[ctx.from.id,JSON.stringify(d)]);
    return showAddPicker(ctx,'categories');
  }
  if(field==='categories') {
    await pool.query("UPDATE admin_sessions SET step='age_rating',data=$2,updated_at=NOW() WHERE telegram_user_id=$1",[ctx.from.id,JSON.stringify(d)]);
    return ctx.reply('Yosh chegarasini tanlang yoki o‘zingiz yozing:',Markup.inlineKeyboard([['0+','6+','7+'].map(v=>Markup.button.callback(v,'addage:'+encodeURIComponent(v))),['9+','10+','12+'].map(v=>Markup.button.callback(v,'addage:'+encodeURIComponent(v))),['13+','16+','18+'].map(v=>Markup.button.callback(v,'addage:'+encodeURIComponent(v))),[Markup.button.callback('✍️ Qo‘lda yozish','addage:custom')],[Markup.button.callback('⏭ Davom etish','addskip:age_rating')]]));
  }
  await pool.query("UPDATE admin_sessions SET step='extended_metadata',data=$2,updated_at=NOW() WHERE telegram_user_id=$1",[ctx.from.id,JSON.stringify(d)]);
  return ctx.reply('Qo‘shimcha metadata (ixtiyoriy) yuboring. Har bir qator alohida: Premyera sanasi: YYYY-MM-DD; Rejissyorlar: Ism; Ism; Aktyorlar: Ism (Personaj); Ism; Mukofotlar: Nomi | Tashkilot | Yo‘nalish | Yil | won/nominated/shortlisted; Treylerlar: https://... | Til | ha/yo‘q. O‘tkazib yuborish mumkin.',Markup.inlineKeyboard([[Markup.button.callback('⏭ O‘tkazib yuborish','addskip:extended_metadata')]]));
}
bot.action(/^addpick:(country|categories|studio):(\d+)$/,async ctx=>{
  if(!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  const field=ctx.match[1],idx=Number(ctx.match[2]),s=await adminSession(ctx.from.id);
  if(!s||s.step!==field) return ctx.answerCbQuery('Bu tanlov faol emas.',{show_alert:true});
  const options=s.data._pickerOptions||[],name=options[idx]; if(!name) return ctx.answerCbQuery('Variant topilmadi.');
  const key=field==='country'?'countries':field==='categories'?'categories':'studios';
  const set=new Set(s.data[key]||[]); set.has(name)?set.delete(name):set.add(name);
  const arr=[...set],d={...s.data,[key]:arr};
  if(field==='country') d.country=arr.join(', ')||null;
  if(field==='studio') d.studio=arr.join(', ')||null;
  await pool.query('UPDATE admin_sessions SET data=$2,updated_at=NOW() WHERE telegram_user_id=$1',[ctx.from.id,JSON.stringify(d)]);
  await ctx.answerCbQuery(set.has(name)?'Tanlandi':'Bekor qilindi');
  return ctx.editMessageText(ADD_PICKERS[field].title+'\nBir nechta variantni tanlang:',addPickerKeyboard(field,options,arr));
});
bot.action(/^addpickdone:(country|categories|studio)$/,async ctx=>{
  if(!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  const field=ctx.match[1],s=await adminSession(ctx.from.id);
  if(!s||s.step!==field) return ctx.answerCbQuery('Bu bosqich faol emas.',{show_alert:true});
  await ctx.answerCbQuery('Saqlandi'); return continueAddPicker(ctx,field,{...s.data});
});
bot.action(/^addpickskip:(country|categories|studio)$/,async ctx=>{
  if(!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  const field=ctx.match[1],s=await adminSession(ctx.from.id);
  if(!s||s.step!==field) return ctx.answerCbQuery('Bu bosqich faol emas.',{show_alert:true});
  await ctx.answerCbQuery('O‘tkazib yuborildi');
  const d={...s.data};
  if(field==='country'){d.country=null;d.countries=[];}
  if(field==='categories')d.categories=[];
  if(field==='studio'){d.studio=null;d.studios=[];}
  return continueAddPicker(ctx,field,d);
});
bot.action(/^addpickmanual:(country|categories|studio)$/,async ctx=>{
  if(!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  const field=ctx.match[1],s=await adminSession(ctx.from.id);
  if(!s||s.step!==field) return ctx.answerCbQuery('Bu bosqich faol emas.',{show_alert:true});
  await ctx.answerCbQuery();
  await pool.query("UPDATE admin_sessions SET step=$2,updated_at=NOW() WHERE telegram_user_id=$1",[ctx.from.id,field+'_manual']);
  return ctx.reply(field==='country'?'Davlatlarni vergul bilan yuboring:':field==='categories'?'Janrlarni vergul bilan yuboring:':'Studiyalarni vergul bilan yuboring:');
});



bot.action('admin:add',async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Avval /admin orqali kiring.',{show_alert:true});
  await ctx.answerCbQuery();
  await pool.query(
    "INSERT INTO admin_sessions (telegram_user_id,step,data) VALUES ($1,'type','{}') ON CONFLICT (telegram_user_id) DO UPDATE SET step='type',data='{}',updated_at=NOW()",
    [ctx.from.id]
  );
  return ctx.reply('Kontent turini tanlang:',Markup.inlineKeyboard([
    [Markup.button.callback('🎬 Film','addtype:movie')],
    [Markup.button.callback('📺 Serial','addtype:series')]
  ]));
});

bot.command('add',async ctx=>{
  if (!isAdmin(ctx)) return ctx.reply('Bu buyruq faqat admin uchun.');
  await pool.query(
    `INSERT INTO admin_sessions (telegram_user_id,step,data) VALUES ($1,'type','{}')
     ON CONFLICT (telegram_user_id) DO UPDATE SET step='type',data='{}',updated_at=NOW()`,[ctx.from.id]);
  return ctx.reply('Kontent turini tanlang:',Markup.inlineKeyboard([
    [Markup.button.callback('🎬 Film','addtype:movie')],
    [Markup.button.callback('📺 Serial','addtype:series')]
  ]));
});
bot.action(/^addtype:(movie|series)$/,async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  await ctx.answerCbQuery();
  await pool.query("UPDATE admin_sessions SET step='title',data=data || $2::jsonb,updated_at=NOW() WHERE telegram_user_id=$1",
    [ctx.from.id,JSON.stringify({type:ctx.match[1]})]);
  return ctx.reply('Kontentning o‘zbekcha nomini yuboring. Bu nom katalogda ko‘rinadi:');
});
bot.action(/^addskip:(original_title|aliases|poster|year|country|categories|age_rating|studio|extended_metadata)$/,async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  await ctx.answerCbQuery();
  const transitions={
    original_title:['original_title','aliases','Muqobil nomlarni vergul bilan yuboring (ruscha, inglizcha va boshqalar) yoki o‘tkazib yuboring:',Markup.inlineKeyboard([[Markup.button.callback('⏭ Davom etish','addskip:aliases')]])],
    aliases:['aliases','year','Chiqarilgan yilini yuboring (masalan 2024) yoki o‘tkazib yuboring:',Markup.inlineKeyboard([[Markup.button.callback('⏭ Davom etish','addskip:year')]])],
    poster:['poster','confirm','Poster yuklanmadi. Ma’lumotlarni tekshirish uchun /confirm yuboring.',Markup.inlineKeyboard([[Markup.button.callback('⏭ Postersiz davom etish','addskip:poster')]])],
    year:['year','country','Kino qaysi davlat(lar)da ishlangan? Davlat nomini yuboring. Bir nechta bo‘lsa vergul bilan ajrating (masalan: AQSH, Buyuk Britaniya) yoki o‘tkazib yuboring:',Markup.inlineKeyboard([[Markup.button.callback('⏭ Davom etish','addskip:country')]])],
    country:['country','categories','Kategoriyalarni vergul bilan yuboring (masalan: Jangari, Drama) yoki o‘tkazib yuboring:',Markup.inlineKeyboard([[Markup.button.callback('⏭ Davom etish','addskip:categories')]])],
    categories:['categories','age_rating','Yosh chegarasini tanlang yoki o‘zingiz yozing:',Markup.inlineKeyboard([['0+','6+','7+'].map(v=>Markup.button.callback(v,'addage:'+encodeURIComponent(v))),['9+','10+','12+'].map(v=>Markup.button.callback(v,'addage:'+encodeURIComponent(v))),['13+','16+','18+'].map(v=>Markup.button.callback(v,'addage:'+encodeURIComponent(v))),[Markup.button.callback('✍️ Qo‘lda yozish','addage:custom')],[Markup.button.callback('⏭ Davom etish','addskip:age_rating')]])],
    age_rating:['age_rating','studio','Qaysi studiya mahsuloti? Masalan: Warner Bros. yoki o‘tkazib yuboring:',Markup.inlineKeyboard([[Markup.button.callback('⏭ Davom etish','addskip:studio')]])],
    studio:['studio','extended_metadata','Qo‘shimcha metadata yuboring yoki o‘tkazib yuboring.',Markup.inlineKeyboard([[Markup.button.callback('⏭ O‘tkazib yuborish','addskip:extended_metadata')]])],
    extended_metadata:['extended_metadata','code','Kontent kodini yuboring (1–8 raqam) yoki RANDOM deb yozing.',null]
  };
  const [expected,next,prompt,keyboard]=transitions[ctx.match[1]];
  const session=await adminSession(ctx.from.id);
  if (!session || session.step!==expected) return ctx.reply('Bu bosqich allaqachon yakunlangan.');
  await pool.query("UPDATE admin_sessions SET step=$2,data=CASE WHEN $3='categories' THEN data || '{\"categories\":[]}'::jsonb ELSE data END,updated_at=NOW() WHERE telegram_user_id=$1",[ctx.from.id,next,ctx.match[1]]);
  if (['country','categories','studio'].includes(next)) return showAddPicker(ctx,next);
  if (next==='confirm') {
    const current=await adminSession(ctx.from.id);
    const d=current?.data || {};
    return ctx.reply(`Tekshiring:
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
Poster: Yo‘q
Kod: ${d.code}

Saqlash uchun /confirm, bekor qilish uchun /cancel`);
  }
  return ctx.reply(prompt,keyboard || undefined);
});
bot.action(/^addage:(.+)$/,async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  const choice=decodeURIComponent(ctx.match[1]);
  const session=await adminSession(ctx.from.id);
  if (!session || session.step!=='age_rating') return ctx.answerCbQuery('Yosh chegarasi bosqichi faol emas.',{show_alert:true});
  if (choice==='custom') {
    await ctx.answerCbQuery();
    return ctx.reply('Yosh chegarasini qo‘lda yozing (masalan 14+, PG-13). 10 belgigacha:');
  }
  await ctx.answerCbQuery('Tanlandi: '+choice);
  await pool.query("UPDATE admin_sessions SET step='studio',data=data || $2::jsonb,updated_at=NOW() WHERE telegram_user_id=$1",
    [ctx.from.id,JSON.stringify({age_rating:choice})]);
  return showAddPicker(ctx,'studio');
});

bot.command('confirm',async ctx=>{
  if (!isAdmin(ctx)) return ctx.reply('Ruxsat yo‘q.');
  const s=await adminSession(ctx.from.id);
  if (!s || s.step!=='confirm') return ctx.reply('Tasdiqlanadigan qoralama yo‘q.');
  const d=s.data,readyToPublish=Boolean(d.poster_file_id && d.year && d.country && (d.categories||[]).length && d.age_rating && d.studio),client=await pool.connect();
  try {
    await client.query('BEGIN');
    const id=await uniqueContentId(client);
    await client.query(
      'INSERT INTO contents (id,code,type,title,original_title,poster_file_id,year,country,age_rating,duration_minutes,studio,status,release_date) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)',
      [id,d.code,d.type,d.title,d.original_title || null,d.poster_file_id || null,d.year,d.country || null,d.age_rating || null,d.duration_minutes || null,d.studio || null,readyToPublish ? 'active' : 'draft',d.extendedMetadata?.release_date || null]
    );
    for (const alias of (d.aliases || [])) {
      await client.query('INSERT INTO content_aliases (content_id,alias,language) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',[id,alias,/[А-Яа-яЁё]/.test(alias)?'ru':'other']);
    }
    if (d.original_title) await client.query('INSERT INTO content_aliases (content_id,alias,language) VALUES ($1,$2,\'en\') ON CONFLICT DO NOTHING',[id,d.original_title]);
    for (const name of (d.categories || [])) {
      const cat=await client.query(
        `INSERT INTO categories (name,slug) VALUES ($1,$2)
         ON CONFLICT (name) DO UPDATE SET name=EXCLUDED.name RETURNING id`,[name,slugify(name)]);
      await client.query('INSERT INTO content_categories (content_id,category_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',[id,cat.rows[0].id]);
    }
    let unitId = null;
    if (d.type==='movie') {
      const unit = await client.query("INSERT INTO content_units (content_id,unit_type,sort_order) VALUES ($1,'movie_main',1) RETURNING id",[id]);
      unitId = unit.rows[0].id;
    }
    await require('../../services/contentMetadata').persistExtendedMetadata(client,id,d.extendedMetadata || {});
    await client.query('DELETE FROM admin_sessions WHERE telegram_user_id=$1',[ctx.from.id]);
    await client.query('COMMIT');
    const nextStep = d.type==='movie'
      ? (readyToPublish ? `Video qo‘shish uchun /upload buyrug‘ini yuboring.` : `Avval /missing bo‘limida poster va qolgan ma’lumotlarni to‘ldiring; keyin video yuklash ro‘yxatida paydo bo‘ladi.`)
      : `Avval epizod qo‘shing: /addunit ${d.code} episode 1 1, keyin /upload yuboring.`;
    let catalogMessage = '';
    if (!readyToPublish) {
      catalogMessage = '\n🗃 Kontent bazaga qoralama sifatida saqlandi. Poster yo‘q bo‘lsa /missing → Poster rasmi yetishmaydi; boshqa ma’lumotlar qolgan bo‘lsa /missing → Ma’lumotlar yetishmaydi bo‘limidan to‘ldiring.';
    } else {
      try {
        const result = await publishCatalog(id);
        catalogMessage = result.published
          ? '\n✅ Katalog kanaliga post yuborildi.'
          : `\n⚠️ Katalog post qilinmadi: ${result.reason}.`;
      } catch (publishError) {
        console.error('Catalog publish after confirm failed:', publishError);
        catalogMessage = `\n⚠️ Bazaga saqlandi, lekin katalog kanaliga yuborilmadi: ${publishError.description || publishError.message}`;
      }
    }
    return ctx.reply(`✅ Kontent yaratildi. Kod: ${d.code}${catalogMessage}\n${nextStep}`);
  } catch(e) {
    await client.query('ROLLBACK'); console.error(e); return ctx.reply('Saqlashda xatolik: '+e.message);
  } finally { client.release(); }
});

bot.command('cancel',async ctx=>{
  if (!isAdmin(ctx)) return;
  await pool.query('DELETE FROM admin_sessions WHERE telegram_user_id=$1',[ctx.from.id]);
  return ctx.reply('Joriy jarayon bekor qilindi.');
});

bot.command('editmeta',async ctx=>{
  if(!isAdmin(ctx)) return ctx.reply('Ruxsat yo‘q.');
  const code=ctx.message.text.trim().split(/\\s+/)[1];
  if(!code) return ctx.reply('Foydalanish: /editmeta KOD');
  const found=await pool.query('SELECT id,title FROM contents WHERE code=$1',[code]);
  if(!found.rowCount) return ctx.reply('Kontent kodi topilmadi.');
  await pool.query("INSERT INTO admin_sessions (telegram_user_id,step,data) VALUES ($1,'extended_metadata_edit',$2) ON CONFLICT (telegram_user_id) DO UPDATE SET step='extended_metadata_edit',data=EXCLUDED.data,updated_at=NOW()",[ctx.from.id,JSON.stringify({content_id:found.rows[0].id})]);
  return ctx.reply('“'+found.rows[0].title+'” uchun qo‘shimcha metadata yuboring. Format: Premyera sanasi: YYYY-MM-DD; Rejissyorlar: Ism; Ism; Aktyorlar: Ism (Personaj); Ism; Mukofotlar: Nomi | Tashkilot | Yo‘nalish | Yil | won/nominated/shortlisted; Treylerlar: https://... | Til | ha/yo‘q. Bo‘sh qoldirilgan maydonlar o‘zgarmaydi.');
});

bot.command('addunit',async ctx=>{
  if (!isAdmin(ctx)) return ctx.reply('Ruxsat yo‘q.');
  const p=ctx.message.text.trim().split(/\s+/),code=p[1],kind=p[2];
  if (!code || !['part','episode'].includes(kind)) return ctx.reply('Film: /addunit KOD part QISM\nSerial: /addunit KOD episode FASL EPIZOD');
  const c=await pool.query('SELECT id,type FROM contents WHERE code=$1',[code]);
  if (!c.rowCount) return ctx.reply('Kontent kodi topilmadi.');
  const titleStart=kind==='part'?4:5;
  const title=p.slice(titleStart).join(' ') || null;
  const contentId=c.rows[0].id;
  const isPart=kind==='part' && c.rows[0].type==='movie' && /^\d+$/.test(p[3]||'');
  const isEpisode=kind==='episode' && c.rows[0].type==='series' && /^\d+$/.test(p[3]||'') && /^\d+$/.test(p[4]||'');
  if (!isPart && !isEpisode) return ctx.reply('Kontent turi yoki qism/fasl/epizod raqami noto‘g‘ri.');
  const client=await pool.connect();
  let unit;
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)',[contentId]);
    const duplicate=isPart
      ? await client.query("SELECT id FROM content_units WHERE content_id=$1 AND unit_type='movie_part' AND part_number=$2",[contentId,Number(p[3])])
      : await client.query("SELECT id FROM content_units WHERE content_id=$1 AND unit_type='episode' AND season_number=$2 AND episode_number=$3",[contentId,Number(p[3]),Number(p[4])]);
    if (duplicate.rowCount) {
      await client.query('ROLLBACK');
      return ctx.reply('Bu qism yoki epizod avval yaratilgan. Takroriy yozuv yaratilmadi.');
    }
    unit=isPart
      ? await client.query("INSERT INTO content_units (content_id,unit_type,part_number,title,sort_order) VALUES ($1,'movie_part',$2,$3,$2) RETURNING id",[contentId,Number(p[3]),title])
      : await client.query("INSERT INTO content_units (content_id,unit_type,season_number,episode_number,title,sort_order) VALUES ($1,'episode',$2,$3,$4,$3) RETURNING id",[contentId,Number(p[3]),Number(p[4]),title]);
    await client.query('COMMIT');
  } catch(error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  return ctx.reply(`✅ Qism/epizod yaratildi. Unit ID: ${unit.rows[0].id}\nVideo qo‘shish uchun /upload buyrug‘ini yuboring.`);
});

  async function handleAdminWizardText(ctx,s,value) {
    const d={...s.data};
      if (s.step==='title') {
        d.title=value;
        await pool.query("UPDATE admin_sessions SET step='original_title',data=$2,updated_at=NOW() WHERE telegram_user_id=$1",[ctx.from.id,JSON.stringify(d)]);
        return ctx.reply('🌐 Filmning asl nomini yuboring (masalan: Home Alone) yoki o‘tkazib yuboring:',Markup.inlineKeyboard([[Markup.button.callback('⏭ Davom etish','addskip:original_title')]]));
      }
      if (s.step==='original_title') {
        d.original_title=value;
        await pool.query("UPDATE admin_sessions SET step='aliases',data=$2,updated_at=NOW() WHERE telegram_user_id=$1",[ctx.from.id,JSON.stringify(d)]);
        return ctx.reply('🔎 Qo‘shimcha qidiruv nomlarini vergul bilan yuboring (masalan: Один дома, Uyda yolg‘iz 1) yoki o‘tkazib yuboring:',Markup.inlineKeyboard([[Markup.button.callback('⏭ Davom etish','addskip:aliases')]]));
      }
      if (s.step==='aliases') {
        const aliases=[...new Set(value.split(/[,;]/).map(x=>x.trim()).filter(Boolean))];
        if (aliases.some(x=>x.length>250)) return ctx.reply('Har bir muqobil nom 250 belgidan oshmasin.');
        d.aliases=aliases;
        await pool.query("UPDATE admin_sessions SET step='year',data=$2,updated_at=NOW() WHERE telegram_user_id=$1",[ctx.from.id,JSON.stringify(d)]);
        return ctx.reply('Chiqarilgan yilini yuboring (masalan 2024) yoki o‘tkazib yuboring:',Markup.inlineKeyboard([[Markup.button.callback('⏭ Davom etish','addskip:year')]]));
      }
      if (s.step==='year') {
        if (!/^\d{4}$/.test(value)) return ctx.reply('Yilni 4 xonali raqamda yuboring.');
        d.year=Number(value);
        await pool.query("UPDATE admin_sessions SET step='country',data=$2,updated_at=NOW() WHERE telegram_user_id=$1",[ctx.from.id,JSON.stringify(d)]);
        return showAddPicker(ctx,'country');
      }
      if (s.step==='country_manual' || s.step==='categories_manual' || s.step==='studio_manual') {
        const field=s.step.replace('_manual','');
        const values=[...new Set(value.split(',').map(x=>x.trim()).filter(Boolean))];
        if(values.some(x=>x.length>150)) return ctx.reply('Har bir qiymat 150 belgidan oshmasin.');
        if(field==='country'){d.countries=values;d.country=values.join(', ')||null;}
        if(field==='categories')d.categories=values;
        if(field==='studio'){d.studios=values;d.studio=values.join(', ')||null;}
        return continueAddPicker(ctx,field,d);
      }
      if (['country','categories','studio'].includes(s.step)) return ctx.reply('Variantlarni tugmalar orqali tanlang yoki ✍️ Qo‘lda kiritish tugmasini bosing.');
      if (s.step==='age_rating') {
        if (!value || value.length>10) return ctx.reply('Yosh chegarasi 1–10 belgidan oshmasin. Masalan: 14+, PG-13 yoki 18+.');
        d.age_rating=/^18$/i.test(value) ? '18+' : value;
        await pool.query("UPDATE admin_sessions SET step='studio',data=$2,updated_at=NOW() WHERE telegram_user_id=$1",[ctx.from.id,JSON.stringify(d)]);
        return showAddPicker(ctx,'studio');
      }
      if (s.step==='studio') return ctx.reply('Studiyani tugmalar orqali tanlang yoki ✍️ Qo‘lda kiritish tugmasini bosing.');
      if (s.step==='extended_metadata_edit') {
        let metadata;
        try { metadata=require('../../services/contentMetadata').parseExtendedMetadata(value); }
        catch(error) { return ctx.reply('Metadata xatosi: '+error.message); }
        const client=await pool.connect();
        try {
          await client.query('BEGIN');
          await require('../../services/contentMetadata').persistExtendedMetadata(client,Number(d.content_id),metadata);
          await client.query('DELETE FROM admin_sessions WHERE telegram_user_id=$1',[ctx.from.id]);
          await client.query('COMMIT');
        } catch(error) { await client.query('ROLLBACK'); console.error('Extended metadata update failed:',error); return ctx.reply('Metadata saqlanmadi: '+error.message); }
        finally { client.release(); }
        return ctx.reply('✅ Qo‘shimcha metadata saqlandi.');
      }
      if (s.step==='extended_metadata') {
        try { d.extendedMetadata=require('../../services/contentMetadata').parseExtendedMetadata(value); }
        catch(error) { return ctx.reply('Metadata xatosi: '+error.message); }
        await pool.query("UPDATE admin_sessions SET step='code',data=$2,updated_at=NOW() WHERE telegram_user_id=$1",[ctx.from.id,JSON.stringify(d)]);
        return ctx.reply('✅ Metadata qabul qilindi. Kontent kodini yuboring (1–8 raqam) yoki RANDOM deb yozing.');
      }
      if (s.step==='code') {
        if (value.toUpperCase()!=='RANDOM' && !/^\d{1,8}$/.test(value)) return ctx.reply('Kod 1–8 ta raqamdan iborat bo‘lsin.');
        let code=value;
        if (value.toUpperCase()==='RANDOM') {
          for (let i=0;i<20;i++) {
            code=String(Math.floor(1000+Math.random()*9000));
            const exists=await pool.query('SELECT 1 FROM contents WHERE code=$1',[code]);
            if (!exists.rowCount) break;
          }
        }
        const exists=await pool.query('SELECT 1 FROM contents WHERE code=$1',[code]);
        if (exists.rowCount) return ctx.reply('Bu kod band. Boshqa kod yuboring.');
        d.code=code;
        await pool.query("UPDATE admin_sessions SET step='poster',data=$2,updated_at=NOW() WHERE telegram_user_id=$1",[ctx.from.id,JSON.stringify(d)]);
        return ctx.reply(`✅ Ma’lumotlar kiritildi. Kod: ${d.code}\n\n🖼 Endi kino posterini yuboring. Poster yuklangach, yakuniy tekshiruv chiqadi.\nPostersiz davom etish uchun tugmani bosing.`,Markup.inlineKeyboard([[Markup.button.callback('⏭ Postersiz davom etish','addskip:poster')]]));
      }

    return undefined;
  }
  return { showAddPicker, continueAddPicker, handleAdminWizardText };
};
