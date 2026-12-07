const { Telegraf, Markup } = require('telegraf');
const server = require('./server');
const config = require('./config');
const { pool, initDatabase } = require('./db');
const { uniqueContentId, uniqueUploadCode, slugify } = require('./utils');

const bot = new Telegraf(config.botToken);
const DEFAULT_CATEGORIES = ['Jangari','Komediya','Drama','Fantastika','Sarguzasht','Qo‘rqinchli','Romantika','Multfilm','Anime','Hujjatli','Oilaviy'];
const isAdmin = ctx => config.adminIds.includes(ctx.from?.id);
const escapeHtml = value => String(value ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

async function touchUser(ctx) {
  if (!ctx.from) return;
  await pool.query(
    `INSERT INTO users (telegram_user_id,first_name,username) VALUES ($1,$2,$3)
     ON CONFLICT (telegram_user_id) DO UPDATE SET first_name=EXCLUDED.first_name,
     username=EXCLUDED.username,last_seen_at=NOW()`,
    [ctx.from.id,ctx.from.first_name || null,ctx.from.username || null]
  );
}
async function subscribed(ctx) {
  if (!config.subscriptionChannelId) return true;
  try {
    const m = await ctx.telegram.getChatMember(config.subscriptionChannelId,ctx.from.id);
    return ['creator','administrator','member'].includes(m.status) || (m.status==='restricted' && m.is_member);
  } catch (e) {
    console.error('Subscription check:',e.message);
    return false;
  }
}
async function checkSubscription(ctx) {
  if (await subscribed(ctx)) return true;
  const buttons=[];
  if (config.subscriptionUrl) buttons.push([Markup.button.url('📢 Kanalga obuna bo‘lish',config.subscriptionUrl)]);
  buttons.push([Markup.button.callback('🔄 Obunani tekshirish','subscription:check')]);
  await ctx.reply('Botdan foydalanish uchun majburiy kanalga obuna bo‘ling.',Markup.inlineKeyboard(buttons));
  return false;
}
async function contentByCode(code) {
  const r=await pool.query(
    `SELECT c.*,COALESCE(array_agg(DISTINCT cat.name) FILTER (WHERE cat.name IS NOT NULL),'{}') categories
     FROM contents c LEFT JOIN content_categories cc ON cc.content_id=c.id
     LEFT JOIN categories cat ON cat.id=cc.category_id
     WHERE c.code=$1 AND c.status='active' GROUP BY c.id`,[code]);
  return r.rows[0] || null;
}
async function showContent(ctx,content) {
  if (!content) return ctx.reply('Kontent topilmadi.');
  const units=await pool.query(
    `SELECT u.*,COUNT(v.id) FILTER (WHERE v.status='available')::int AS available_count
     FROM content_units u LEFT JOIN media_variants v ON v.content_unit_id=u.id
     WHERE u.content_id=$1 GROUP BY u.id ORDER BY u.sort_order,u.id`,[content.id]);
  const caption=[
    `🎬 <b>${escapeHtml(content.title)}</b>`,
    content.original_title ? `🌐 ${escapeHtml(content.original_title)}` : null,
    content.year ? `📅 ${content.year}` : null,
    content.country ? `🌍 ${escapeHtml(content.country)}` : null,
    `🏷 ${(content.categories || []).map(escapeHtml).join(', ') || 'Kategoriya yo‘q'}`,
    `🔢 Kod: <code>${content.code}</code>`,
    content.description ? escapeHtml(content.description) : null
  ].filter(Boolean).join('\n');
  const buttons=units.rows.map(u=>{
    const label=u.unit_type==='episode' ? `S${u.season_number} · E${u.episode_number}${u.title ? ' — '+u.title : ''}`
      : u.unit_type==='movie_part' ? `${u.part_number}-qism${u.title ? ' — '+u.title : ''}`
      : '▶️ Filmni ko‘rish';
    return [Markup.button.callback(label,`unit:${u.id}`)];
  });
  const keyboard=Markup.inlineKeyboard(buttons.length ? buttons : [[Markup.button.callback('Video hali qo‘shilmagan','noop')]]);
  return ctx.replyWithPhoto(content.poster_file_id,{caption,parse_mode:'HTML',...keyboard});
}
async function showVariants(ctx,unitId) {
  const r=await pool.query('SELECT id,language,quality,status,file_size_mb FROM media_variants WHERE content_unit_id=$1 ORDER BY language,quality',[unitId]);
  if (!r.rowCount) return ctx.reply('Bu qism/epizod uchun video varianti yo‘q.');
  return ctx.reply('Til va sifatni tanlang:',Markup.inlineKeyboard(r.rows.map(v=>[
    Markup.button.callback(`${v.language} · ${v.quality}${v.file_size_mb !== null ? ` · ${Number(v.file_size_mb).toLocaleString('en-US')} MB` : ''}${v.status==='available'?'':' (kutilmoqda)'}`,
      v.status==='available' ? `variant:${v.id}` : 'noop')
  ])));
}
async function search(ctx,value) {
  const q=String(value || '').trim();
  if (!q) return ctx.reply('Kino kodini yuboring.');
  if (!/^\d{1,8}$/.test(q)) return ctx.reply('🔢 Qidiruv faqat kino kodi orqali ishlaydi. Kino kodini yuboring.');
  const r=await pool.query("SELECT id,title,code FROM contents WHERE code=$1 AND status='active'",[q]);
  await pool.query('INSERT INTO search_logs (telegram_user_id,content_id,searched_value,found) VALUES ($1,$2,$3,$4)',
    [ctx.from.id,r.rows[0]?.id || null,q,r.rowCount>0]);
  if (!r.rowCount) return ctx.reply('😕 Hech narsa topilmadi.');
  if (r.rowCount>1) return ctx.reply('Natijani tanlang:',Markup.inlineKeyboard(r.rows.map(c=>[
    Markup.button.callback(`${c.title} · ${c.code}`,`content:${c.id}`)
  ])));
  const c=await contentByCode(r.rows[0].code);
  return showContent(ctx,c);
}
async function publishCatalog(contentId) {
  if (!config.catalogChannelId) return { published: false, reason: 'CATALOG_CHANNEL_ID sozlanmagan' };
  const r=await pool.query(
    `SELECT c.*,COALESCE(array_agg(DISTINCT cat.name) FILTER (WHERE cat.name IS NOT NULL),'{}') categories
     FROM contents c LEFT JOIN content_categories cc ON cc.content_id=c.id
     LEFT JOIN categories cat ON cat.id=cc.category_id WHERE c.id=$1 GROUP BY c.id`,[contentId]);
  const c=r.rows[0];
  if (!c) throw new Error('Kontent bazadan topilmadi.');
  const v=await pool.query(
    `SELECT DISTINCT language,quality,file_size_mb FROM media_variants m JOIN content_units u ON u.id=m.content_unit_id
     WHERE u.content_id=$1 AND m.status='available' ORDER BY language,quality`,[contentId]);
  const langs=[...new Set(v.rows.map(x=>x.language))].join(', ');
  const qualities=[...new Set(v.rows.map(x=>x.quality))].join(', ');
  const variants=v.rows.map(x=>`• ${x.language} · ${x.quality}${x.file_size_mb !== null ? ` · ${Number(x.file_size_mb).toLocaleString('en-US')} MB` : ''}`).join('\\n');
  const caption=[`🎬 ${c.title}`,c.year ? `📅 ${c.year}` : null,
    `🏷 ${c.categories.join(', ')}`,`🌐 ${langs || 'Video tayyorlanmoqda'}`,
    qualities ? `🎞 ${qualities}` : null,variants ? `📦 Hajmi:\\n${variants}` : null,`🔢 Kod: ${c.code}`].filter(Boolean).join('\\n');
  const username=config.botUsername || bot.botInfo?.username || '';
  const extra=username ? Markup.inlineKeyboard([[Markup.button.url('🤖 Botda ochish',`https://t.me/${username}?start=${c.code}`)]]) : {};
  if (c.public_message_id) {
    await bot.telegram.editMessageCaption(config.catalogChannelId,Number(c.public_message_id),undefined,caption,extra);
    return { published: true, updated: true };
  }
  const sent=await bot.telegram.sendPhoto(config.catalogChannelId,c.poster_file_id,{caption,...extra});
  await pool.query('UPDATE contents SET public_chat_id=$1,public_message_id=$2 WHERE id=$3',[sent.chat.id,sent.message_id,contentId]);
  return { published: true, updated: false, messageId: sent.message_id };
}
bot.start(async ctx=>{
  await touchUser(ctx);
  if (ctx.startPayload && /^\d{1,8}$/.test(ctx.startPayload)) {
    if (!(await checkSubscription(ctx))) return;
    return search(ctx,ctx.startPayload);
  }
  return ctx.reply('🎬 <b>BEK KINO FILM</b> botiga xush kelibsiz!\nKino kodini yuboring.\n/categories — kategoriyalar', {parse_mode:'HTML'});
});
bot.command('help',ctx=>ctx.reply('Yordam:\n• Kino kodini yuboring\n• /categories — kategoriyalar\n• /new — yangi kontent'));
bot.command('search',ctx=>ctx.reply('Kino kodini yuboring. Qidiruv faqat kod orqali ishlaydi.'));
bot.command('categories',async ctx=>{
  if (!(await checkSubscription(ctx))) return;
  const r=await pool.query('SELECT id,name FROM categories ORDER BY name');
  if (!r.rowCount) return ctx.reply('Kategoriyalar hali yo‘q.');
  return ctx.reply('Kategoriyani tanlang:',Markup.inlineKeyboard(r.rows.map(c=>[Markup.button.callback(c.name,`category:${c.id}`)])));
});
bot.command('new',async ctx=>{
  if (!(await checkSubscription(ctx))) return;
  const r=await pool.query("SELECT id,title,code FROM contents WHERE status='active' ORDER BY created_at DESC LIMIT 10");
  if (!r.rowCount) return ctx.reply('Hozircha kontent yo‘q.');
  return ctx.reply('Yangi qo‘shilganlar:',Markup.inlineKeyboard(r.rows.map(c=>[Markup.button.callback(`${c.title} · ${c.code}`,`content:${c.id}`)])));
});
bot.action('subscription:check',async ctx=>{
  if (await subscribed(ctx)) { await ctx.answerCbQuery('Obuna tasdiqlandi'); return ctx.reply('✅ Endi kino kodini yuboring.'); }
  return ctx.answerCbQuery('Obuna aniqlanmadi.',{show_alert:true});
});
bot.action(/^content:(\d+)$/,async ctx=>{
  await ctx.answerCbQuery(); if (!(await checkSubscription(ctx))) return;
  const r=await pool.query('SELECT code FROM contents WHERE id=$1',[ctx.match[1]]);
  if (!r.rowCount) return ctx.reply('Kontent topilmadi.');
  return search(ctx,r.rows[0].code);
});
bot.action(/^category:(\d+)$/,async ctx=>{
  await ctx.answerCbQuery(); if (!(await checkSubscription(ctx))) return;
  const r=await pool.query(
    `SELECT c.id,c.title,c.code FROM contents c JOIN content_categories cc ON cc.content_id=c.id
     WHERE cc.category_id=$1 AND c.status='active' ORDER BY c.title LIMIT 30`,[ctx.match[1]]);
  if (!r.rowCount) return ctx.reply('Bu kategoriyada kontent yo‘q.');
  return ctx.reply('Natijalar:',Markup.inlineKeyboard(r.rows.map(c=>[Markup.button.callback(`${c.title} · ${c.code}`,`content:${c.id}`)])));
});
bot.action(/^unit:(\d+)$/,async ctx=>{
  await ctx.answerCbQuery(); if (!(await checkSubscription(ctx))) return;
  return showVariants(ctx,Number(ctx.match[1]));
});
bot.action(/^variant:(\d+)$/,async ctx=>{
  await ctx.answerCbQuery(); if (!(await checkSubscription(ctx))) return;
  const r=await pool.query("SELECT source_chat_id,source_message_id FROM media_variants WHERE id=$1 AND status='available'",[ctx.match[1]]);
  if (!r.rowCount) return ctx.reply('Bu video hozircha mavjud emas.');
  try { await ctx.telegram.copyMessage(ctx.chat.id,Number(r.rows[0].source_chat_id),Number(r.rows[0].source_message_id)); }
  catch(e) { console.error('copyMessage error:',e.message); await ctx.reply('Videoni yuborishda xatolik. Keyinroq urinib ko‘ring.'); }
});
bot.action('noop',ctx=>ctx.answerCbQuery('Bu variant hali tayyor emas.'));

// Admin: /add wizard. Session DB'da saqlanadi, bot restart bo'lsa ham qoladi.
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
  return ctx.reply('Kontent nomini yuboring:');
});
async function adminSession(id) {
  const r=await pool.query('SELECT step,data FROM admin_sessions WHERE telegram_user_id=$1',[id]);
  return r.rows[0] || null;
}
bot.on('photo',async(ctx,next)=>{
  if (!isAdmin(ctx)) return next();
  const s=await adminSession(ctx.from.id);
  if (!s || s.step!=='poster') return next();
  const d={...s.data,poster_file_id:ctx.message.photo.at(-1).file_id};
  await pool.query("UPDATE admin_sessions SET step='year',data=$2,updated_at=NOW() WHERE telegram_user_id=$1",
    [ctx.from.id,JSON.stringify(d)]);
  return ctx.reply('Chiqarilgan yilini yuboring (masalan 2024).');
});
bot.on('text',async(ctx,next)=>{
  if (ctx.message.text.startsWith('/')) return next();
  if (isAdmin(ctx)) {
    const s=await adminSession(ctx.from.id);
    if (s) {
      const value=ctx.message.text.trim(), d={...s.data};
      if (s.step==='title') {
        d.title=value;
        await pool.query("UPDATE admin_sessions SET step='poster',data=$2,updated_at=NOW() WHERE telegram_user_id=$1",[ctx.from.id,JSON.stringify(d)]);
        return ctx.reply('Poster rasmini yuboring.');
      }
      if (s.step==='year') {
        if (!/^\d{4}$/.test(value)) return ctx.reply('Yilni 4 xonali raqamda yuboring.');
        d.year=Number(value);
        await pool.query("UPDATE admin_sessions SET step='categories',data=$2,updated_at=NOW() WHERE telegram_user_id=$1",[ctx.from.id,JSON.stringify(d)]);
        return ctx.reply('Kategoriyalarni vergul bilan yuboring (masalan: Jangari, Drama).');
      }
      if (s.step==='categories') {
        d.categories=value.split(',').map(x=>x.trim()).filter(Boolean);
        await pool.query("UPDATE admin_sessions SET step='code',data=$2,updated_at=NOW() WHERE telegram_user_id=$1",[ctx.from.id,JSON.stringify(d)]);
        return ctx.reply('Kontent kodini yuboring (1–8 raqam) yoki RANDOM deb yozing.');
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
        await pool.query("UPDATE admin_sessions SET step='confirm',data=$2,updated_at=NOW() WHERE telegram_user_id=$1",[ctx.from.id,JSON.stringify(d)]);
        return ctx.reply(`Tekshiring:\nTur: ${d.type}\nNomi: ${d.title}\nYil: ${d.year}\nKategoriya: ${d.categories.join(', ')}\nKod: ${d.code}\n\nSaqlash uchun /confirm, bekor qilish uchun /cancel`);
      }
    }
  }
  await touchUser(ctx);
  if (!(await checkSubscription(ctx))) return;
  return search(ctx,ctx.message.text);
});
bot.command('confirm',async ctx=>{
  if (!isAdmin(ctx)) return ctx.reply('Ruxsat yo‘q.');
  const s=await adminSession(ctx.from.id);
  if (!s || s.step!=='confirm') return ctx.reply('Tasdiqlanadigan qoralama yo‘q.');
  const d=s.data, client=await pool.connect();
  try {
    await client.query('BEGIN');
    const id=await uniqueContentId(client);
    await client.query('INSERT INTO contents (id,code,type,title,poster_file_id,year) VALUES ($1,$2,$3,$4,$5,$6)',
      [id,d.code,d.type,d.title,d.poster_file_id,d.year]);
    for (const name of d.categories) {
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
    await client.query('DELETE FROM admin_sessions WHERE telegram_user_id=$1',[ctx.from.id]);
    await client.query('COMMIT');
    const nextStep = d.type==='movie'
      ? `Video qo‘shish: /addvariant ${d.code} ${unitId} Uzbek 720p`
      : `Serialga epizod qo‘shish: /addunit ${d.code} episode 1 1`;
    let catalogMessage = '';
    try {
      const result = await publishCatalog(id);
      catalogMessage = result.published
        ? '\n✅ Katalog kanaliga post yuborildi.'
        : `\n⚠️ Katalog post qilinmadi: ${result.reason}.`;
    } catch (publishError) {
      console.error('Catalog publish after confirm failed:', publishError);
      catalogMessage = `\n⚠️ Bazaga saqlandi, lekin katalog kanaliga yuborilmadi: ${publishError.description || publishError.message}`;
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
bot.command('addunit',async ctx=>{
  if (!isAdmin(ctx)) return ctx.reply('Ruxsat yo‘q.');
  const p=ctx.message.text.trim().split(/\s+/),code=p[1],kind=p[2];
  if (!code || !['part','episode'].includes(kind)) return ctx.reply('Film: /addunit KOD part QISM\nSerial: /addunit KOD episode FASL EPIZOD');
  const c=await pool.query('SELECT id,type FROM contents WHERE code=$1',[code]);
  if (!c.rowCount) return ctx.reply('Kontent kodi topilmadi.');
  const titleStart=kind==='part'?4:5;
  const title=p.slice(titleStart).join(' ') || null;
  let unit;
  if (kind==='part' && c.rows[0].type==='movie' && /^\d+$/.test(p[3]||'')) {
    unit=await pool.query("INSERT INTO content_units (content_id,unit_type,part_number,title,sort_order) VALUES ($1,'movie_part',$2,$3,$2) RETURNING id",
      [c.rows[0].id,Number(p[3]),title]);
  } else if (kind==='episode' && c.rows[0].type==='series' && /^\d+$/.test(p[3]||'') && /^\d+$/.test(p[4]||'')) {
    unit=await pool.query("INSERT INTO content_units (content_id,unit_type,season_number,episode_number,title,sort_order) VALUES ($1,'episode',$2,$3,$4,$3) RETURNING id",
      [c.rows[0].id,Number(p[3]),Number(p[4]),title]);
  } else return ctx.reply('Kontent turi yoki qism/fasl/epizod raqami noto‘g‘ri.');
  return ctx.reply(`✅ Qism/epizod yaratildi. Unit ID: ${unit.rows[0].id}\nVideo: /addvariant ${code} ${unit.rows[0].id} Uzbek 720p`);
});
// Admin videoni botga yuboradi; bot uni arxiv kanaliga ko'chiradi.
bot.command('upload',async ctx=>{
  if (!isAdmin(ctx)) return ctx.reply('Ruxsat yo‘q.');
  const r=await pool.query("SELECT id,title,code,type FROM contents WHERE status='active' ORDER BY title LIMIT 50");
  if (!r.rowCount) return ctx.reply('Avval /add orqali kontent yarating.');
  await pool.query(
    "INSERT INTO admin_sessions (telegram_user_id,step,data) VALUES ($1,'upload_content','{}') ON CONFLICT (telegram_user_id) DO UPDATE SET step='upload_content',data='{}',updated_at=NOW()",
    [ctx.from.id]);
  return ctx.reply('Videoni qaysi kontentga qo‘shamiz?',Markup.inlineKeyboard(r.rows.map(c=>[
    Markup.button.callback(`${c.type==='series'?'📺':'🎬'} ${c.title} · ${c.code}`,`uploadcontent:${c.id}`)
  ])));
});
bot.action(/^uploadcontent:(\\d+)$/,async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  await ctx.answerCbQuery();
  const id=Number(ctx.match[1]);
  const c=await pool.query("SELECT id,title FROM contents WHERE id=$1 AND status='active'",[id]);
  if (!c.rowCount) return ctx.reply('Kontent topilmadi.');
  const u=await pool.query("SELECT id,unit_type,season_number,episode_number,part_number,title FROM content_units WHERE content_id=$1 ORDER BY sort_order,id",[id]);
  if (!u.rowCount) return ctx.reply('Bu kontentda qism yoki epizod yo‘q. Avval /addunit buyrug‘i bilan qo‘shing.');
  await pool.query("UPDATE admin_sessions SET step='upload_unit',data=$2,updated_at=NOW() WHERE telegram_user_id=$1",
    [ctx.from.id,JSON.stringify({content_id:id,content_title:c.rows[0].title})]);
  return ctx.reply('Qism yoki epizodni tanlang:',Markup.inlineKeyboard(u.rows.map(x=>{
    const label=x.unit_type==='episode' ? `S${x.season_number} · E${x.episode_number}${x.title?' — '+x.title:''}`
      : x.unit_type==='movie_part' ? `${x.part_number}-qism${x.title?' — '+x.title:''}` : '🎬 Asosiy film';
    return [Markup.button.callback(label,`uploadunit:${x.id}`)];
  })));
});
bot.action(/^uploadunit:(\\d+)$/,async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  await ctx.answerCbQuery();
  const s=await adminSession(ctx.from.id);
  if (!s || s.step!=='upload_unit') return ctx.reply('Upload jarayoni topilmadi. /upload ni qayta yuboring.');
  const unitId=Number(ctx.match[1]);
  const valid=await pool.query("SELECT id FROM content_units WHERE id=$1 AND content_id=$2",[unitId,s.data.content_id]);
  if (!valid.rowCount) return ctx.reply('Qism/epizod topilmadi.');
  await pool.query("UPDATE admin_sessions SET step='upload_language',data=data || $2::jsonb,updated_at=NOW() WHERE telegram_user_id=$1",
    [ctx.from.id,JSON.stringify({unit_id:unitId})]);
  return ctx.reply('Video tilini tanlang:',Markup.inlineKeyboard([
    [Markup.button.callback('🇺🇿 O‘zbekcha','uploadlang:Uzbek')],
    [Markup.button.callback('🇷🇺 Ruscha','uploadlang:Russian')]
  ]));
});
bot.action(/^uploadlang:(Uzbek|Russian)$/,async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  await ctx.answerCbQuery();
  const s=await adminSession(ctx.from.id);
  if (!s || s.step!=='upload_language') return ctx.reply('Upload jarayoni topilmadi. /upload ni qayta yuboring.');
  await pool.query("UPDATE admin_sessions SET step='upload_quality',data=data || $2::jsonb,updated_at=NOW() WHERE telegram_user_id=$1",
    [ctx.from.id,JSON.stringify({language:ctx.match[1]})]);
  return ctx.reply('Video sifatini yuboring (masalan: 480p, 720p, 1080p).');
});
async function handleUploadVideo(ctx) {
  if (!isAdmin(ctx)) return;
  const s=await adminSession(ctx.from.id);
  if (!s || s.step!=='upload_video') return;
  const msg=ctx.message;
  const file=msg.video || msg.document;
  if (!file || (msg.document && !msg.document.mime_type?.startsWith('video/'))) {
    return ctx.reply('Iltimos, videoni video sifatida yoki video fayl (document) qilib yuboring.');
  }
  if (!config.archiveChannelId) return ctx.reply('ARCHIVE_CHANNEL_ID sozlanmagan.');
  const bytes=Number(file.file_size || 0);
  if (!bytes) return ctx.reply('Telegram video hajmini aniqlamadi. Videoni qayta yuboring.');
  const mb=Number((bytes/1024/1024).toFixed(2));
  const uploadCode=await uniqueUploadCode(pool);
  const client=await pool.connect();
  let variantId;
  try {
    await client.query('BEGIN');
    const v=await client.query(
      "INSERT INTO media_variants (content_unit_id,upload_code,language,quality,status) VALUES ($1,$2,$3,$4,'awaiting_video') RETURNING id",
      [s.data.unit_id,uploadCode,s.data.language,s.data.quality]);
    variantId=v.rows[0].id;
    await client.query('COMMIT');
  } catch(e) {
    await client.query('ROLLBACK');
    if (e.code==='23505') return ctx.reply('Bu qismda shu til va sifatdagi variant avval mavjud. Boshqa sifat tanlang yoki mavjud variantni boshqaring.');
    throw e;
  } finally { client.release(); }
  try {
    const copied=await ctx.telegram.copyMessage(config.archiveChannelId,ctx.chat.id,msg.message_id,{
      caption:uploadCode
    });
    await pool.query(
      "UPDATE media_variants SET source_chat_id=$1,source_message_id=$2,file_size_bytes=$3,file_size_mb=$4,status='available',updated_at=NOW() WHERE id=$5",
      [config.archiveChannelId,copied.message_id,bytes,mb,variantId]);
    await pool.query('DELETE FROM admin_sessions WHERE telegram_user_id=$1',[ctx.from.id]);
    let catalogNote='Katalog kanali yangilandi.';
    try {
      const content=await pool.query('SELECT content_id FROM content_units WHERE id=$1',[s.data.unit_id]);
      if (content.rowCount) await publishCatalog(content.rows[0].content_id);
    } catch (catalogError) {
      console.error('Catalog publish after admin upload failed:',catalogError);
      catalogNote='⚠️ Video arxivlandi, ammo katalog kanalini yangilashda xatolik: '+(catalogError.description || catalogError.message);
    }
    return ctx.reply(`✅ Video muvaffaqiyatli arxivlandi!\\n📦 Hajmi: ${mb} MB\\n🌐 Til: ${s.data.language}\\n🎞 Sifat: ${s.data.quality}\\n🔐 Arxiv kodi: ${uploadCode}\\n${catalogNote}`);
  } catch(e) {
    console.error('Admin video upload failed:',e);
    await pool.query("UPDATE media_variants SET status='error',updated_at=NOW() WHERE id=$1",[variantId]);
    return ctx.reply('Videoni arxivlash yoki katalogni yangilashda xatolik: '+(e.description || e.message));
  }
}
bot.on('video',handleUploadVideo);
bot.on('document',handleUploadVideo);

bot.command('publish',async ctx=>{
  if (!isAdmin(ctx)) return ctx.reply('Ruxsat yo‘q.');
  const code=(ctx.message.text.split(/\\s+/)[1] || '').trim();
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
bot.command('addvariant',async ctx=>{
  if (!isAdmin(ctx)) return ctx.reply('Ruxsat yo‘q.');
  const p=ctx.message.text.trim().split(/\s+/),code=p[1],unitId=p[2],meta=p.slice(3);
  if (!code || !unitId || meta.length<2) return ctx.reply('Format: /addvariant KOD UNIT_ID LANGUAGE QUALITY\nMasalan: /addvariant 1025 1 Uzbek 720p');
  const u=await pool.query('SELECT u.id FROM content_units u JOIN contents c ON c.id=u.content_id WHERE c.code=$1 AND u.id=$2',[code,unitId]);
  if (!u.rowCount) return ctx.reply('Kontent yoki qism/epizod topilmadi.');
  const language=meta.slice(0,-1).join(' '),quality=meta.at(-1),uploadCode=await uniqueUploadCode(pool);
  try {
    await pool.query('INSERT INTO media_variants (content_unit_id,upload_code,language,quality) VALUES ($1,$2,$3,$4)',[unitId,uploadCode,language,quality]);
    return ctx.reply(`✅ Video varianti yaratildi.\nTil: ${language}\nSifat: ${quality}\nUpload kodi: <code>${uploadCode}</code>\nVideoni arxiv kanaliga caption sifatida shu kod bilan yuboring.`,{parse_mode:'HTML'});
  } catch(e) {
    if (e.code==='23505') return ctx.reply('Bu qismda shu til va sifat varianti avval qo‘shilgan.');
    console.error(e); return ctx.reply('Video variantini yaratib bo‘lmadi.');
  }
});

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

bot.command('stats',async ctx=>{
  if (!isAdmin(ctx)) return ctx.reply('Ruxsat yo‘q.');
  const q=await Promise.all([
    pool.query('SELECT COUNT(*)::int n FROM contents'),
    pool.query("SELECT COUNT(*)::int n FROM contents WHERE type='movie'"),
    pool.query("SELECT COUNT(*)::int n FROM contents WHERE type='series'"),
    pool.query('SELECT COUNT(*)::int n FROM content_units'),
    pool.query('SELECT COUNT(*)::int n FROM media_variants'),
    pool.query("SELECT COUNT(*)::int n FROM media_variants WHERE status='awaiting_video'"),
    pool.query('SELECT COUNT(*)::int n FROM users')
  ]);
  return ctx.reply(`📊 Statistika\nKontent: ${q[0].rows[0].n}\nFilmlar: ${q[1].rows[0].n}\nSeriallar: ${q[2].rows[0].n}\nQismlar/epizodlar: ${q[3].rows[0].n}\nVideo variantlar: ${q[4].rows[0].n}\nVideo kutilmoqda: ${q[5].rows[0].n}\nFoydalanuvchilar: ${q[6].rows[0].n}`);
});

// Arxiv kanaliga yuborilgan video caption'ida faqat upload_code bo‘lishi kerak.
bot.on('channel_post',async ctx=>{
  console.info('Channel post received:', { chatId: ctx.chat.id, title: ctx.chat.title || null, messageId: ctx.channelPost.message_id, expectedArchiveId: config.archiveChannelId });
  if (!config.archiveChannelId || ctx.chat.id!==config.archiveChannelId) {
    if (config.archiveChannelId && ctx.chat.id!==config.archiveChannelId) {
      for (const adminId of config.adminIds) bot.telegram.sendMessage(adminId,
        `ℹ️ Bot kanal postini oldi, lekin bu arxiv kanali emas. Kelgan kanal ID: ${ctx.chat.id}; sozlangan ARCHIVE_CHANNEL_ID: ${config.archiveChannelId}`).catch(()=>{});
    }
    return;
  }
  const code=ctx.channelPost.caption?.trim();
  const isVideo = Boolean(ctx.channelPost.video) ||
    Boolean(ctx.channelPost.document?.mime_type?.startsWith('video/'));
  if (!isVideo || !code || !/^\d{1,12}$/.test(code)) {
    const reason = !isVideo ? 'post video emas' : !code ? 'caption yo‘q' : 'caption faqat raqamli upload kodi bo‘lishi kerak';
    console.warn('Archive channel: video yoki caption formati mos emas.', { chatId: ctx.chat.id, messageId: ctx.channelPost.message_id, reason });
    for (const adminId of config.adminIds) bot.telegram.sendMessage(adminId,
      `⚠️ Arxiv kanalidagi post bog‘lanmadi: ${reason}. Avval /addvariant orqali upload kodi oling va videoni caption'ga faqat shu kod bilan yuboring.`).catch(()=>{});
    return;
  }
  const linked=await pool.query(
    `UPDATE media_variants
     SET source_chat_id=$1,source_message_id=$2,status='available',updated_at=NOW()
     WHERE upload_code=$3 AND status='awaiting_video'
     RETURNING id,content_unit_id`,
    [ctx.chat.id,ctx.channelPost.message_id,code]
  );
  if (!linked.rowCount) {
    console.warn(`Archive channel: ${code} kodi bo‘yicha kutilayotgan video varianti topilmadi.`);
    for (const adminId of config.adminIds) bot.telegram.sendMessage(adminId,`⚠️ Video bog‘lanmadi. Upload kodi topilmadi yoki avval ishlatilgan: ${code}`).catch(()=>{});
    return;
  }
  const v=linked.rows[0];
  const c=await pool.query('SELECT content_id FROM content_units WHERE id=$1',[v.content_unit_id]);
  if (c.rowCount) {
    try {
      const result = await publishCatalog(c.rows[0].content_id);
      if (!result.published) {
        for (const adminId of config.adminIds) bot.telegram.sendMessage(adminId,`⚠️ Video bazaga bog‘landi, ammo katalog post qilinmadi: ${result.reason}`).catch(()=>{});
      }
    } catch (error) {
      console.error('Catalog update after archive video failed:', error);
      for (const adminId of config.adminIds) bot.telegram.sendMessage(adminId,`⚠️ Video bazaga bog‘landi, lekin katalog kanalini yangilashda xatolik: ${error.description || error.message}`).catch(()=>{});
    }
  }
  for (const adminId of config.adminIds) bot.telegram.sendMessage(adminId,`✅ Video arxiv kanalidan bazaga bog‘landi. Upload kodi: ${code}`).catch(()=>{});
});

bot.catch((error,ctx)=>{
  console.error('Bot error:',error);
  if (ctx?.reply) ctx.reply('Xatolik yuz berdi. Keyinroq urinib ko‘ring.').catch(()=>{});
});
(async()=>{
  try {
    await initDatabase();
    for (const name of DEFAULT_CATEGORIES) {
      await pool.query('INSERT INTO categories (name,slug) VALUES ($1,$2) ON CONFLICT (name) DO NOTHING',[name,slugify(name)]);
    }
    let delay = 5000;
    while (true) {
      try {
        await bot.launch({ allowedUpdates: ['message','callback_query','channel_post'] });
        console.log('BEK_KINO_FILM bot ishga tushdi.');
        console.log('Kanal diagnostikasi:\n' + await channelDiagnostics());
        break;
      } catch (e) {
        console.error(`Telegram ulanish xatosi. ${delay/1000} soniyadan keyin qayta uriniladi:`, e.message);
        await new Promise(resolve => setTimeout(resolve, delay));
        delay = Math.min(delay * 2, 60000);
      }
    }
  } catch(e) {
    console.error('Database startup error:',e);
    process.exit(1);
  }
})();
process.once('SIGINT',()=>{ bot.stop('SIGINT'); server.close(()=>console.log('HTTP server yopildi.')); });
process.once('SIGTERM',()=>{ bot.stop('SIGTERM'); server.close(()=>console.log('HTTP server yopildi.')); });
