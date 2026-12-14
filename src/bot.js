const { Telegraf, Markup } = require('telegraf');
const crypto = require('node:crypto');
const config = require('./config');
const { pool } = require('./db');
const { uniqueContentId, uniqueUploadCode, slugify } = require('./utils');
const { escapeHtml, fitCaptionLines, formatDuration } = require('./utils/telegram');
const { homeKeyboard, adminMenuKeyboard } = require('./keyboards/mainMenu');
const { detectVideoQuality, extractVideoMetadata } = require('./services/videoMetadata');
const { createSubscriptionService } = require('./services/subscriptionService');
const { createCatalogService } = require('./services/catalogService');
const { createAdminSessionRepository } = require('./repositories/adminSessionRepository');
const { registerCatalogHandlers } = require('./handlers/catalogHandlers');
const { registerContentHandlers } = require('./handlers/contentHandlers');

const bot = new Telegraf(config.botToken);
const { subscribed, checkSubscription } = createSubscriptionService({ config, Markup });
const { contentByCode, publishCatalog } = createCatalogService({
  pool, config, bot, Markup, escapeHtml, fitCaptionLines
});
const adminSessions = createAdminSessionRepository(pool);
const adminSession = adminSessions.getByTelegramUserId;
const adminUsers = new Set();
const pendingAdminAuth = new Set();
const pendingPasswordChange = new Set();
const isAdmin = ctx => ctx.chat?.type === 'private' && adminUsers.has(ctx.from?.id);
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
  await pool.query("UPDATE admin_sessions SET step='code',data=$2,updated_at=NOW() WHERE telegram_user_id=$1",[ctx.from.id,JSON.stringify(d)]);
  return ctx.reply('Kontent kodini yuboring (1–8 raqam) yoki RANDOM deb yozing.');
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


function hashAdminPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (error, derivedKey) => {
      if (error) return reject(error);
      resolve(salt + ':' + derivedKey.toString('hex'));
    });
  });
}
async function verifyAdminPassword(password) {
  const result = await pool.query(
    "SELECT setting_value FROM bot_settings WHERE setting_key='admin_password_hash'"
  );
  if (!result.rowCount) return false;
  const [salt, stored] = result.rows[0].setting_value.split(':');
  if (!salt || !stored) return false;
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (error, derivedKey) => {
      if (error) return reject(error);
      const actual = Buffer.from(derivedKey.toString('hex'), 'hex');
      const expected = Buffer.from(stored, 'hex');
      resolve(actual.length === expected.length && crypto.timingSafeEqual(actual, expected));
    });
  });
}
async function initializeAdminPassword() {
  const existing = await pool.query(
    "SELECT 1 FROM bot_settings WHERE setting_key='admin_password_hash'"
  );
  if (existing.rowCount) return;

  if (!config.adminPassword) {
    console.warn('Admin password is not initialized. Set ADMIN_PASSWORD (8–64 characters) in the hosting environment.');
    return;
  }
  if (config.adminPassword.length < 8 || config.adminPassword.length > 64) {
    throw new Error('ADMIN_PASSWORD must be 8–64 characters long.');
  }
  const passwordHash = await hashAdminPassword(config.adminPassword);
  await pool.query(
    "INSERT INTO bot_settings (setting_key,setting_value) VALUES ('admin_password_hash',$1) ON CONFLICT (setting_key) DO NOTHING",
    [passwordHash]
  );
  console.log('Initial admin password securely initialized in database.');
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
// Har qanday yangi admin buyrug‘i avvalgi wizardni bekor qiladi.
// /confirm qoralamani tasdiqlashi kerak, shu sababli u istisno.
bot.use(async (ctx,next)=>{
  const text=ctx.message?.text || '';
  const command=text.match(/^\/([a-z0-9_]+)(?:@\w+)?(?:\s|$)/i)?.[1]?.toLowerCase();
  if (isAdmin(ctx) && command && command!=='cancel') {
    if (command==='confirm') {
      await pool.query("DELETE FROM admin_sessions WHERE telegram_user_id=$1 AND step<>'confirm'",[ctx.from.id]);
    } else {
      await pool.query('DELETE FROM admin_sessions WHERE telegram_user_id=$1',[ctx.from.id]);
    }
  }
  return next();
});

bot.start(async ctx=>{
  if (ctx.from) {
    await pool.query(
      `INSERT INTO users (telegram_user_id,first_name,username,started_at,start_count)
       VALUES ($1,$2,$3,NOW(),1)
       ON CONFLICT (telegram_user_id) DO UPDATE SET
       first_name=EXCLUDED.first_name,username=EXCLUDED.username,
       last_seen_at=NOW(),started_at=COALESCE(users.started_at,NOW()),
       start_count=users.start_count+1`,
      [ctx.from.id,ctx.from.first_name || null,ctx.from.username || null]
    );
  }
  if (ctx.startPayload && /^\d{1,8}$/.test(ctx.startPayload)) {
    if (!(await checkSubscription(ctx))) return;
    return search(ctx,ctx.startPayload);
  }
  return sendHome(ctx);
});
bot.command('admin',async ctx=>{
  if (ctx.chat.type!=='private') return ctx.reply('Xavfsizlik uchun /admin buyrug‘ini bot bilan shaxsiy chatda yuboring.');
  if (isAdmin(ctx)) return ctx.reply('Admin menyusi:',adminMenuKeyboard());
  const configured=await pool.query("SELECT 1 FROM bot_settings WHERE setting_key='admin_password_hash'");
  if (!configured.rowCount) {
    return ctx.reply('🔒 Admin paroli hali sozlanmagan. Hosting sozlamalarida ADMIN_PASSWORD nomli maxfiy o‘zgaruvchini 8–64 belgili parol bilan kiriting va botni qayta ishga tushiring.');
  }
  pendingAdminAuth.add(ctx.from.id);
  return ctx.reply('🔐 Admin parolini yuboring (8–64 belgi). Eski 4 xonali parol bo‘lsa, kirgandan keyin uni yangilash talab qilinadi:');
});
bot.command('logout',async ctx=>{
  pendingAdminAuth.delete(ctx.from.id);
  pendingPasswordChange.delete(ctx.from.id);
  adminUsers.delete(ctx.from.id);
  await pool.query('DELETE FROM admin_sessions WHERE telegram_user_id=$1',[ctx.from.id]);
  return ctx.reply('✅ Admin rejimidan chiqdingiz. Endi oddiy foydalanuvchisiz.',homeKeyboard());
});
bot.command('setadminpassword',async ctx=>{
  if (!isAdmin(ctx)) return ctx.reply('Bu buyruq faqat admin uchun. Avval /admin orqali kiring.');
  pendingPasswordChange.add(ctx.from.id);
  return ctx.reply('Yangi admin parolini yuboring (8–64 belgi, harf va raqam aralash bo‘lishi tavsiya etiladi):');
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
bot.action('admin:upload',async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Avval /admin orqali kiring.',{show_alert:true});
  await ctx.answerCbQuery();
  await pool.query(
    "INSERT INTO admin_sessions (telegram_user_id,step,data) VALUES ($1,'upload_content','{}') ON CONFLICT (telegram_user_id) DO UPDATE SET step='upload_content',data='{}',updated_at=NOW()",
    [ctx.from.id]
  );
  return showUploadContents(ctx,0);
});
bot.action('admin:stats',async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Avval /admin orqali kiring.',{show_alert:true});
  await ctx.answerCbQuery();
  return sendStats(ctx);
});
bot.action('admin:commands',async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Avval /admin orqali kiring.',{show_alert:true});
  await ctx.answerCbQuery();
  return ctx.reply(
    `🧰 <b>ADMIN BUYRUQLARI</b>

🔐 <b>Kirish va xavfsizlik</b>
/admin — admin rejimiga kirish
/logout — admin rejimidan chiqish
/setadminpassword — admin parolini almashtirish

🎬 <b>Kino va video boshqaruvi</b>
/add — yangi kino yoki serial yaratish
/confirm — kiritilgan kontentni tasdiqlash
/addunit KOD part QISM — filmga yangi qism qo‘shish
/addunit KOD episode FASL EPIZOD — serialga epizod qo‘shish
/upload — video yuklash yoki yangi qismga video biriktirish
/missing — yetishmayotgan poster, ma’lumot, til va sifatlarni ko‘rish hamda to‘ldirish
/delete KOD — kontentni arxivlash va katalog postini olib tashlash

📢 <b>Katalog va tekshiruv</b>
/publish KOD — katalog postini yangilash yoki joylash
/checkchannels — kanal huquqlarini tekshirish

📊 <b>Nazorat</b>
/stats — statistika va to‘liq yuklangan kinolar ro‘yxati
/cancel — joriy admin jarayonini bekor qilish

📌 <b>Admin bo‘limlari</b>
Yetishmayotgan qismlar — poster, metadata va video variantlarini to‘ldirish.
Buyruqlardagi KOD, QISM, FASL va EPIZOD o‘rniga haqiqiy qiymatlarni yozing.`,
    {parse_mode:'HTML',...adminMenuKeyboard()}
  );
});
bot.action('admin:logout',async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Admin sessiyasi faol emas.',{show_alert:true});
  await ctx.answerCbQuery('Admin rejimidan chiqildi');
  adminUsers.delete(ctx.from.id);
  pendingPasswordChange.delete(ctx.from.id);
  await pool.query('DELETE FROM admin_sessions WHERE telegram_user_id=$1',[ctx.from.id]);
  return ctx.reply('Admin rejimidan chiqdingiz.',homeKeyboard());
});
bot.command('help',async ctx=>{
  if (!(await checkSubscription(ctx))) return;
  return ctx.reply('ℹ️ <b>Botdan foydalanish</b>\n1. Kino kodini yuboring.\n2. Qism yoki epizodni tanlang.\n3. Til va sifatni tanlang.\n4. Video avtomatik yuboriladi.\n\nKategoriyalar va yangi kinolarni menyudan ochishingiz mumkin.',{parse_mode:'HTML',...homeKeyboard()});
});
bot.command('search',ctx=>ctx.reply('🔢 Kino kodini yuboring. Qidiruv faqat kod orqali ishlaydi.',homeKeyboard()));
bot.action('home',async ctx=>{
  await ctx.answerCbQuery();
  if (!(await checkSubscription(ctx))) return;
  return sendHome(ctx);
});
bot.action('home:search',async ctx=>{
  await ctx.answerCbQuery();
  return ctx.reply('🔢 Kino kodini yuboring (1–8 raqam).',homeKeyboard());
});
bot.action('home:favorites',async ctx=>{
  await ctx.answerCbQuery();
  if (!(await checkSubscription(ctx))) return;
  const r=await pool.query(
    `SELECT c.id,c.title,c.code FROM user_favorites f
     JOIN contents c ON c.id=f.content_id
     WHERE f.telegram_user_id=$1 AND c.status='active' AND EXISTS (SELECT 1 FROM media_variants m JOIN content_units u ON u.id=m.content_unit_id WHERE u.content_id=c.id AND m.status='available')
     ORDER BY f.created_at DESC LIMIT 50`,[ctx.from.id]);
  if (!r.rowCount) return ctx.editMessageText('❤️ Sevimlilar ro‘yxatingiz hozircha bo‘sh.',Markup.inlineKeyboard([[Markup.button.callback('🏠 Bosh menyu','home')]]));
  const rows=r.rows.map(c=>[Markup.button.callback(`${c.title} · ${c.code}`,`content:${c.id}`)]);
  return ctx.reply('❤️ <b>Mening sevimlilarim</b>',{parse_mode:'HTML',...Markup.inlineKeyboard([...rows,[Markup.button.callback('🏠 Bosh menyu','home')]])});
});
bot.action('home:history',async ctx=>{
  await ctx.answerCbQuery();
  if (!(await checkSubscription(ctx))) return;
  const r=await pool.query(
    `SELECT c.id,c.title,c.code,h.last_viewed_at,h.view_count FROM user_watch_history h
     JOIN contents c ON c.id=h.content_id
     WHERE h.telegram_user_id=$1 AND c.status='active' AND EXISTS (SELECT 1 FROM media_variants m JOIN content_units u ON u.id=m.content_unit_id WHERE u.content_id=c.id AND m.status='available')
     ORDER BY h.last_viewed_at DESC LIMIT 30`,[ctx.from.id]);
  if (!r.rowCount) return ctx.editMessageText('🕘 Ko‘rish tarixingiz hozircha bo‘sh.',Markup.inlineKeyboard([[Markup.button.callback('🏠 Bosh menyu','home')]]));
  const rows=r.rows.map(c=>[Markup.button.callback(`${c.title} · ${c.code} · ${c.view_count}x`,`content:${c.id}`)]);
  return ctx.reply('🕘 <b>Ko‘rish tarixi</b>',{parse_mode:'HTML',...Markup.inlineKeyboard([...rows,[Markup.button.callback('🧹 Tarixni tozalash','history:clear')],[Markup.button.callback('🏠 Bosh menyu','home')]])});
});
bot.action('history:clear',async ctx=>{
  await ctx.answerCbQuery();
  await pool.query('DELETE FROM user_watch_history WHERE telegram_user_id=$1',[ctx.from.id]);
  return ctx.editMessageText('🧹 Ko‘rish tarixi tozalandi.');
});
bot.action(/^favorite:(\d+)$/,async ctx=>{
  if (!(await checkSubscription(ctx))) {
    return ctx.answerCbQuery('Avval kanalga obuna bo‘ling.',{show_alert:true});
  }
  const contentId=Number(ctx.match[1]);
  const removed=await pool.query(
    'DELETE FROM user_favorites WHERE telegram_user_id=$1 AND content_id=$2 RETURNING 1',
    [ctx.from.id,contentId]
  );
  if (removed.rowCount) return ctx.answerCbQuery('Sevimlilardan olib tashlandi.');

  const added=await pool.query(
    'INSERT INTO user_favorites (telegram_user_id,content_id) SELECT $1,$2 WHERE EXISTS (SELECT 1 FROM contents WHERE id=$2) ON CONFLICT DO NOTHING RETURNING 1',
    [ctx.from.id,contentId]
  );
  if (!added.rowCount) return ctx.answerCbQuery('Kino topilmadi yoki allaqachon saqlangan.');
  return ctx.answerCbQuery('❤️ Sevimlilarga qo‘shildi.');
});
bot.action('home:help',async ctx=>{
  await ctx.answerCbQuery();
  return ctx.reply('ℹ️ <b>Botdan foydalanish</b>\n1. Kino kodini yuboring.\n2. Qism yoki epizodni tanlang.\n3. Til va sifatni tanlang.\n4. Video avtomatik yuboriladi.',{parse_mode:'HTML',...homeKeyboard()});
});
bot.command('categories',async ctx=>{
  if (!(await checkSubscription(ctx))) return;
  const r=await pool.query(`SELECT cat.id,cat.name FROM categories cat
    JOIN content_categories cc ON cc.category_id=cat.id
    JOIN contents c ON c.id=cc.content_id
    WHERE c.status='active' AND EXISTS (SELECT 1 FROM media_variants m JOIN content_units u ON u.id=m.content_unit_id WHERE u.content_id=c.id AND m.status='available')
    GROUP BY cat.id,cat.name ORDER BY cat.name`);
  if (!r.rowCount) return ctx.reply('Kategoriyalar hali yo‘q.');
  return ctx.reply('📂 Kategoriyani tanlang:',Markup.inlineKeyboard([
    ...r.rows.map(c=>[Markup.button.callback(c.name,`category:${c.id}`)]),
    [Markup.button.callback('🏠 Bosh menyu','home')]
  ]));
});
bot.command('new',async ctx=>{
  if (!(await checkSubscription(ctx))) return;
  const r=await pool.query("SELECT c.id,c.title,c.code FROM contents c WHERE c.status='active' AND EXISTS (SELECT 1 FROM media_variants m JOIN content_units u ON u.id=m.content_unit_id WHERE u.content_id=c.id AND m.status='available') ORDER BY c.created_at DESC LIMIT 10");
  if (!r.rowCount) return ctx.reply('Hozircha kontent yo‘q.');
  const movieRows=[];
  for (let i=0;i<r.rows.length;i+=2) {
    movieRows.push(r.rows.slice(i,i+2).map(c=>Markup.button.callback(`${c.title} · ${c.code}`,`content:${c.id}`)));
  }
  return ctx.reply('🆕 Yangi qo‘shilganlar · oxirgi 10 ta:',Markup.inlineKeyboard([
    ...movieRows,
    [Markup.button.callback('🏠 Bosh menyu','home')]
  ]));
});
bot.action('home:categories',async ctx=>{
  await ctx.answerCbQuery();
  if (!(await checkSubscription(ctx))) return;
  const r=await pool.query(`SELECT cat.id,cat.name FROM categories cat
    JOIN content_categories cc ON cc.category_id=cat.id
    JOIN contents c ON c.id=cc.content_id
    WHERE c.status='active' AND EXISTS (SELECT 1 FROM media_variants m JOIN content_units u ON u.id=m.content_unit_id WHERE u.content_id=c.id AND m.status='available')
    GROUP BY cat.id,cat.name ORDER BY cat.name`);
  if (!r.rowCount) return ctx.reply('Kategoriyalar hali yo‘q.',homeKeyboard());
  return ctx.reply('📂 Kategoriyani tanlang:',Markup.inlineKeyboard([
    ...r.rows.map(c=>[Markup.button.callback(c.name,`category:${c.id}`)]),
    [Markup.button.callback('🏠 Bosh menyu','home')]
  ]));
});
bot.action('home:new',async ctx=>{
  await ctx.answerCbQuery();
  if (!(await checkSubscription(ctx))) return;
  const r=await pool.query("SELECT c.id,c.title,c.code FROM contents c WHERE c.status='active' AND EXISTS (SELECT 1 FROM media_variants m JOIN content_units u ON u.id=m.content_unit_id WHERE u.content_id=c.id AND m.status='available') ORDER BY c.created_at DESC LIMIT 10");
  if (!r.rowCount) return ctx.reply('Hozircha kontent yo‘q.',homeKeyboard());
  const movieRows=[];
  for (let i=0;i<r.rows.length;i+=2) {
    movieRows.push(r.rows.slice(i,i+2).map(c=>Markup.button.callback(`${c.title} · ${c.code}`,`content:${c.id}`)));
  }
  return ctx.reply('🆕 Yangi qo‘shilganlar · oxirgi 10 ta:',Markup.inlineKeyboard([
    ...movieRows,
    [Markup.button.callback('🏠 Bosh menyu','home')]
  ]));
});
bot.action('home:popular',async ctx=>{
  await ctx.answerCbQuery();
  if (!(await checkSubscription(ctx))) return;
  const r=await pool.query(`SELECT c.id,c.title,c.code,COALESCE(SUM(v.view_count),0)::int AS views
    FROM contents c LEFT JOIN content_views v ON v.content_id=c.id
    WHERE c.status='active' AND EXISTS (SELECT 1 FROM media_variants m JOIN content_units u ON u.id=m.content_unit_id WHERE u.content_id=c.id AND m.status='available') GROUP BY c.id ORDER BY views DESC,c.created_at DESC LIMIT 10`);
  if (!r.rowCount) return ctx.reply('Hozircha mashhur kontent yo‘q.',homeKeyboard());
  const rows=r.rows.map(c=>[Markup.button.callback(`${c.title} · ${c.views} ▶️`,`content:${c.id}`)]);
  return ctx.reply('🔥 Eng ko‘p ko‘rilgan kinolar:',Markup.inlineKeyboard([...rows,[Markup.button.callback('🏠 Bosh menyu','home')]]));
});
bot.action('home:top',async ctx=>{
  await ctx.answerCbQuery();
  if (!(await checkSubscription(ctx))) return;
  const r=await pool.query(`SELECT c.id,c.title,c.code,ROUND(AVG(cr.rating)::numeric,1) AS score,COUNT(cr.rating)::int AS votes
    FROM contents c JOIN content_ratings cr ON cr.content_id=c.id
    WHERE c.status='active' AND EXISTS (SELECT 1 FROM media_variants m JOIN content_units u ON u.id=m.content_unit_id WHERE u.content_id=c.id AND m.status='available') GROUP BY c.id HAVING COUNT(cr.rating)>0
    ORDER BY AVG(cr.rating) DESC,COUNT(cr.rating) DESC LIMIT 10`);
  if (!r.rowCount) return ctx.reply('Hali reyting berilgan kinolar yo‘q.',homeKeyboard());
  const rows=r.rows.map(c=>[Markup.button.callback(`${c.title} · ⭐ ${c.score}/5`,`content:${c.id}`)]);
  return ctx.reply('⭐ Eng yuqori baholangan kinolar:',Markup.inlineKeyboard([...rows,[Markup.button.callback('🏠 Bosh menyu','home')]]));
});
bot.action('subscription:check',async ctx=>{
  if (await subscribed(ctx)) { await ctx.answerCbQuery('Obuna tasdiqlandi'); return ctx.reply('✅ Endi kino kodini yuboring.'); }
  return ctx.answerCbQuery('Obuna aniqlanmadi.',{show_alert:true});
});
bot.action(/^content:(\d+)$/,async ctx=>{
  await ctx.answerCbQuery(); if (!(await checkSubscription(ctx))) return;
  const r=await pool.query('SELECT code FROM contents WHERE id=$1',[ctx.match[1]]);
  if (!r.rowCount) return catalogNotFound(ctx);
  return search(ctx,r.rows[0].code);
});
bot.action(/^category:(\d+)$/,async ctx=>{
  await ctx.answerCbQuery(); if (!(await checkSubscription(ctx))) return;
  const r=await pool.query(
    `SELECT c.id,c.title,c.code FROM contents c JOIN content_categories cc ON cc.content_id=c.id
     WHERE cc.category_id=$1 AND c.status='active' AND EXISTS (SELECT 1 FROM media_variants m JOIN content_units u ON u.id=m.content_unit_id WHERE u.content_id=c.id AND m.status='available') ORDER BY c.title LIMIT 30`,[ctx.match[1]]);
  if (!r.rowCount) return ctx.reply('Bu kategoriyada kontent yo‘q.');
  return ctx.reply('Natijalar:',Markup.inlineKeyboard([
    ...r.rows.map(c=>[Markup.button.callback(`${c.title} · ${c.code}`,`content:${c.id}`)]),
    [Markup.button.callback('⬅️ Kategoriyalar','home:categories')],
    [Markup.button.callback('🏠 Bosh menyu','home')]
  ]));
});
bot.action(/^unit:(\d+)$/,async ctx=>{
  await ctx.answerCbQuery(); if (!(await checkSubscription(ctx))) return;
  const unit=await pool.query("SELECT u.content_id FROM content_units u JOIN contents c ON c.id=u.content_id WHERE u.id=$1 AND c.status='active'",[ctx.match[1]]);
  if (!unit.rowCount) return catalogNotFound(ctx);
  return showVariants(ctx,Number(ctx.match[1]),unit.rows[0].content_id);
});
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

bot.action(/^variant:(\d+)$/,async ctx=>{
  await ctx.answerCbQuery();
  if (!(await checkSubscription(ctx))) return;
  return sendVariant(ctx,Number(ctx.match[1]));
});
bot.action(/^rate:(\d+):(\d+)$/,async ctx=>{
  if (!(await checkSubscription(ctx))) return;
  const contentId=Number(ctx.match[1]), score=Number(ctx.match[2]);
  if (score<1 || score>5) return ctx.answerCbQuery('Baho 1 dan 5 gacha bo‘lishi kerak.',{show_alert:true});
  await pool.query(
    `INSERT INTO content_ratings (content_id,telegram_user_id,rating)
     VALUES ($1,$2,$3)
     ON CONFLICT (content_id,telegram_user_id) DO UPDATE SET rating=EXCLUDED.rating,updated_at=NOW()`,
    [contentId,ctx.from.id,score]
  );
  await ctx.answerCbQuery('⭐ Bahoyingiz saqlandi: '+score+'/5');
  const [item,summary]=await Promise.all([
    pool.query("SELECT title FROM contents WHERE id=$1 AND status='active'",[contentId]),
    pool.query('SELECT ROUND(AVG(rating)::numeric,1) AS average,COUNT(*)::int AS count FROM content_ratings WHERE content_id=$1',[contentId])
  ]);
  if (!item.rowCount) return;
  const average=summary.rows[0].average;
  const count=summary.rows[0].count;
  // Baholash xabarini shu zahoti yakuniy holatga almashtiramiz:
  // tugmalar yo‘qoladi va alohida baholash oynasi ochiq qolmaydi.
  return ctx.editMessageText(
    `✅ <b>Bahoyingiz qabul qilindi!</b>\\n\\n🎬 ${escapeHtml(item.rows[0].title)}\\n⭐ Sizning bahoyingiz: <b>${score}/5</b>\\n📊 BEK reytingi: ${average}/5 (${count} ta baho)`,
    { parse_mode: 'HTML' }
  );
});
bot.action('noop',ctx=>ctx.answerCbQuery('Bu tugma hozircha faol emas.'));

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
  return ctx.reply('Kontentning o‘zbekcha nomini yuboring. Bu nom katalogda ko‘rinadi:');
});
bot.action(/^addskip:(original_title|aliases|poster|year|country|categories|age_rating|studio)$/,async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  await ctx.answerCbQuery();
  const transitions={
    original_title:['original_title','aliases','Muqobil nomlarni vergul bilan yuboring (ruscha, inglizcha va boshqalar) yoki o‘tkazib yuboring:',Markup.inlineKeyboard([[Markup.button.callback('⏭ Davom etish','addskip:aliases')]])],
    aliases:['aliases','poster','🖼 Poster rasmini yuboring yoki keyinroq qo‘shish uchun o‘tkazing.',Markup.inlineKeyboard([[Markup.button.callback('⏭ Postersiz davom etish','addskip:poster')]])],
    poster:['poster','year','Chiqarilgan yilini yuboring (masalan 2024) yoki o‘tkazib yuboring:',Markup.inlineKeyboard([[Markup.button.callback('⏭ Davom etish','addskip:year')]])],
    year:['year','country','Kino qaysi davlat(lar)da ishlangan? Davlat nomini yuboring. Bir nechta bo‘lsa vergul bilan ajrating (masalan: AQSH, Buyuk Britaniya) yoki o‘tkazib yuboring:',Markup.inlineKeyboard([[Markup.button.callback('⏭ Davom etish','addskip:country')]])],
    country:['country','categories','Kategoriyalarni vergul bilan yuboring (masalan: Jangari, Drama) yoki o‘tkazib yuboring:',Markup.inlineKeyboard([[Markup.button.callback('⏭ Davom etish','addskip:categories')]])],
    categories:['categories','age_rating','Yosh chegarasini tanlang yoki o‘zingiz yozing:',Markup.inlineKeyboard([['0+','6+','7+'].map(v=>Markup.button.callback(v,'addage:'+encodeURIComponent(v))),['9+','10+','12+'].map(v=>Markup.button.callback(v,'addage:'+encodeURIComponent(v))),['13+','16+','18+'].map(v=>Markup.button.callback(v,'addage:'+encodeURIComponent(v))),[Markup.button.callback('✍️ Qo‘lda yozish','addage:custom')],[Markup.button.callback('⏭ Davom etish','addskip:age_rating')]])],
    age_rating:['age_rating','studio','Qaysi studiya mahsuloti? Masalan: Warner Bros. yoki o‘tkazib yuboring:',Markup.inlineKeyboard([[Markup.button.callback('⏭ Davom etish','addskip:studio')]])],
    studio:['studio','code','Kontent kodini yuboring (1–8 raqam) yoki RANDOM deb yozing.',null]
  };
  const [expected,next,prompt,keyboard]=transitions[ctx.match[1]];
  const session=await adminSession(ctx.from.id);
  if (!session || session.step!==expected) return ctx.reply('Bu bosqich allaqachon yakunlangan.');
  await pool.query("UPDATE admin_sessions SET step=$2,data=CASE WHEN $3='categories' THEN data || '{\"categories\":[]}'::jsonb ELSE data END,updated_at=NOW() WHERE telegram_user_id=$1",[ctx.from.id,next,ctx.match[1]]);
  if (['country','categories','studio'].includes(next)) return showAddPicker(ctx,next);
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
bot.on('photo',async(ctx,next)=>{
  if (!isAdmin(ctx)) return next();
  const s=await adminSession(ctx.from.id);
  if (s && s.step==='missing_poster') {
    const contentId=Number(s.data.content_id);
    await pool.query('UPDATE contents SET poster_file_id=$1,updated_at=NOW() WHERE id=$2',[ctx.message.photo.at(-1).file_id,contentId]);
    await ctx.reply('✅ Poster saqlandi. Endi yetishmayotgan ma’lumotlarni tekshiramiz.');
    return continueMissingCompletion(ctx,contentId);
  }
  if (!s || s.step!=='poster') return next();
  const d={...s.data,poster_file_id:ctx.message.photo.at(-1).file_id};
  await pool.query("UPDATE admin_sessions SET step='year',data=$2,updated_at=NOW() WHERE telegram_user_id=$1",
    [ctx.from.id,JSON.stringify(d)]);
  return ctx.reply('Chiqarilgan yilini yuboring (masalan 2024) yoki o‘tkazib yuboring:',Markup.inlineKeyboard([[Markup.button.callback('⏭ Davom etish','addskip:year')]]));
});
bot.on('text',async(ctx,next)=>{
  const textValue=ctx.message.text.trim();
  if (pendingAdminAuth.has(ctx.from.id)) {
    if (ctx.chat.type!=='private') return ctx.reply('Parolni bot bilan shaxsiy chatda yuboring.');
    if (textValue.startsWith('/')) return next();
    const lock=await pool.query(
      'SELECT GREATEST(1,CEIL(EXTRACT(EPOCH FROM (locked_until-NOW())))::int) AS seconds FROM admin_login_attempts WHERE telegram_user_id=$1 AND locked_until>NOW()',
      [ctx.from.id]
    );
    if (lock.rowCount) return ctx.reply(`🔒 Juda ko‘p xato urinish. ${lock.rows[0].seconds} soniyadan keyin qayta urinib ko‘ring.`);
    if (!(textValue.length>=8 && textValue.length<=64) && !/^\d{4}$/.test(textValue)) {
      return ctx.reply('Parol 8–64 belgidan iborat bo‘lishi kerak. Eski 4 xonali parol ham faqat bir marta yangilash uchun qabul qilinadi.');
    }
    const valid=await verifyAdminPassword(textValue);
    if (!valid) {
      const failure=await pool.query(
        `INSERT INTO admin_login_attempts (telegram_user_id,failed_attempts,updated_at)
         VALUES ($1,1,NOW())
         ON CONFLICT (telegram_user_id) DO UPDATE SET
           failed_attempts=CASE WHEN admin_login_attempts.locked_until IS NOT NULL AND admin_login_attempts.locked_until<=NOW()
             THEN 1 ELSE admin_login_attempts.failed_attempts+1 END,
           locked_until=CASE WHEN
             (CASE WHEN admin_login_attempts.locked_until IS NOT NULL AND admin_login_attempts.locked_until<=NOW()
               THEN 1 ELSE admin_login_attempts.failed_attempts+1 END)>=5
             THEN NOW()+INTERVAL '15 minutes' ELSE NULL END,
           updated_at=NOW()
         RETURNING failed_attempts,locked_until`,
        [ctx.from.id]
      );
      return ctx.reply(failure.rows[0].locked_until
        ? '⛔ 5 marta xato kiritildi. 15 daqiqaga bloklandingiz.'
        : '❌ Parol noto‘g‘ri. Qayta urinib ko‘ring.');
    }
    await pool.query('DELETE FROM admin_login_attempts WHERE telegram_user_id=$1',[ctx.from.id]);
    pendingAdminAuth.delete(ctx.from.id);
    adminUsers.add(ctx.from.id);
    if (/^\d{4}$/.test(textValue)) {
      pendingPasswordChange.add(ctx.from.id);
      return ctx.reply('⚠️ Eski 4 xonali parol xavfsiz emas. Davom etish uchun yangi 8–64 belgili parol o‘rnating:');
    }
    return ctx.reply('✅ Admin rejimi yoqildi. Boshqaruv menyusi:',adminMenuKeyboard());
  }
  if (pendingPasswordChange.has(ctx.from.id)) {
    if (ctx.chat.type!=='private') return ctx.reply('Yangi parolni shaxsiy chatda yuboring.');
    if (textValue.startsWith('/')) return next();
    if (!isAdmin(ctx)) { pendingPasswordChange.delete(ctx.from.id); return ctx.reply('Admin sessiyasi tugagan.'); }
    if (textValue.length<8 || textValue.length>64) return ctx.reply('Yangi parol 8–64 belgidan iborat bo‘lishi kerak.');
    const passwordHash=await hashAdminPassword(textValue);
    await pool.query(
      "INSERT INTO bot_settings (setting_key,setting_value) VALUES ('admin_password_hash',$1) ON CONFLICT (setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=NOW()",
      [passwordHash]
    );
    pendingPasswordChange.delete(ctx.from.id);
    return ctx.reply('✅ Admin paroli yangilandi. Boshqaruv menyusi:',adminMenuKeyboard());
  }
  if (ctx.message.text.startsWith('/')) return next();
  if (isAdmin(ctx)) {
    const s=await adminSession(ctx.from.id);
    if (s) {
      const value=ctx.message.text.trim(), d={...s.data};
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
        await pool.query("UPDATE admin_sessions SET step='poster',data=$2,updated_at=NOW() WHERE telegram_user_id=$1",[ctx.from.id,JSON.stringify(d)]);
        return ctx.reply('🖼 Poster rasmini yuboring yoki keyinroq qo‘shish uchun o‘tkazing:',Markup.inlineKeyboard([[Markup.button.callback('⏭ Postersiz davom etish','addskip:poster')]]));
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
        d.age_rating=value;
        await pool.query("UPDATE admin_sessions SET step='studio',data=$2,updated_at=NOW() WHERE telegram_user_id=$1",[ctx.from.id,JSON.stringify(d)]);
        return showAddPicker(ctx,'studio');
      }
      if (s.step==='studio') return ctx.reply('Studiyani tugmalar orqali tanlang yoki ✍️ Qo‘lda kiritish tugmasini bosing.');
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
        return ctx.reply(`Tekshiring:\nTur: ${d.type}\nO‘zbekcha nomi: ${d.title}\nAsl nomi: ${d.original_title || 'Ko‘rsatilmagan'}\nMuqobil nomlar: ${d.aliases?.join(', ') || 'Ko‘rsatilmagan'}\nYil: ${d.year ?? 'Ko‘rsatilmagan'}\nDavlat: ${d.country || 'Ko‘rsatilmagan'}\nKategoriya: ${d.categories?.join(', ') || 'Ko‘rsatilmagan'}\nYosh chegarasi: ${d.age_rating || 'Ko‘rsatilmagan'}\nDavomiyligi: Video yuklangach avtomatik aniqlanadi\nStudiya: ${d.studio || 'Ko‘rsatilmagan'}\nPoster: ${d.poster_file_id ? 'Yuklangan' : 'Yo‘q'}\nKod: ${d.code}\n\nSaqlash uchun /confirm, bekor qilish uchun /cancel`);
      }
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
  const d=s.data,readyToPublish=Boolean(d.poster_file_id && d.year && d.country && (d.categories||[]).length && d.age_rating && d.studio),client=await pool.connect();
  try {
    await client.query('BEGIN');
    const id=await uniqueContentId(client);
    await client.query(
      'INSERT INTO contents (id,code,type,title,original_title,poster_file_id,year,country,age_rating,duration_minutes,studio,status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
      [id,d.code,d.type,d.title,d.original_title || null,d.poster_file_id || null,d.year,d.country || null,d.age_rating || null,d.duration_minutes || null,d.studio || null,readyToPublish ? 'active' : 'draft']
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
    await client.query('DELETE FROM admin_sessions WHERE telegram_user_id=$1',[ctx.from.id]);
    await client.query('COMMIT');
    const nextStep = d.type==='movie'
      ? (readyToPublish ? `Video qo‘shish uchun /upload buyrug‘ini yuboring.` : `Avval /missing bo‘limida poster va qolgan ma’lumotlarni to‘ldiring; keyin video yuklash ro‘yxatida paydo bo‘ladi.`)
      : `Avval epizod qo‘shing: /addunit ${d.code} episode 1 1, keyin /upload yuboring.`;
    let catalogMessage = '';
    if (!readyToPublish) {
      catalogMessage = '\\n🖼 Poster yoki ma’lumot yetishmaydi: kontent qoralama sifatida saqlandi, /missing bo‘limidan to‘ldiring.';
    } else {
      try {
        const result = await publishCatalog(id);
        catalogMessage = result.published
          ? '\\n✅ Katalog kanaliga post yuborildi.'
          : `\\n⚠️ Katalog post qilinmadi: ${result.reason}.`;
      } catch (publishError) {
        console.error('Catalog publish after confirm failed:', publishError);
        catalogMessage = `\\n⚠️ Bazaga saqlandi, lekin katalog kanaliga yuborilmadi: ${publishError.description || publishError.message}`;
      }
    }
    return ctx.reply(`✅ Kontent yaratildi. Kod: ${d.code}${catalogMessage}\n${nextStep}`);
  } catch(e) {
    await client.query('ROLLBACK'); console.error(e); return ctx.reply('Saqlashda xatolik: '+e.message);
  } finally { client.release(); }
});
// Admin: kontentni xavfsiz o'chirish (bazada archived holatiga o'tkaziladi).
bot.command('delete',async ctx=>{
  if (!isAdmin(ctx)) return ctx.reply('Ruxsat yo‘q.');
  const code=(ctx.message.text.split(/\s+/)[1] || '').trim();
  if (!/^\d{1,8}$/.test(code)) return ctx.reply('Foydalanish: /delete KINO_KODI');
  const result=await pool.query(
    "SELECT id,title,code,type FROM contents WHERE code=$1 AND status='active'",
    [code]
  );
  if (!result.rowCount) return ctx.reply('Faol kino yoki serial bu kodi bilan topilmadi.');
  const item=result.rows[0];
  return ctx.reply(
    `⚠️ O‘chirishni tasdiqlang:\n\n${item.type==='series'?'📺':'🎬'} ${item.title}\n🔢 Kod: ${item.code}\n\nKontent foydalanuvchilarga ko‘rinmaydi va katalog postidan olib tashlanadi. Shaxsiy arxivdagi video fayllar saqlanadi.`,
    Markup.inlineKeyboard([
      [Markup.button.callback('🗑 Ha, o‘chirilsin',`deleteconfirm:${item.id}`)],
      [Markup.button.callback('Bekor qilish','deletecancel')]
    ])
  );
});
bot.action(/^deleteconfirm:(\d+)$/,async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  await ctx.answerCbQuery();
  const result=await pool.query(
    "UPDATE contents SET status='archived',updated_at=NOW() WHERE id=$1 AND status='active' RETURNING id,title,code,public_chat_id,public_message_id",
    [Number(ctx.match[1])]
  );
  if (!result.rowCount) {
    await ctx.editMessageText('Bu kontent allaqachon o‘chirilgan yoki topilmadi.');
    return;
  }
  const item=result.rows[0];
  let catalogNote='Katalog posti yo‘q yoki sozlanmagan.';
  const chatId=item.public_chat_id || config.catalogChannelId;
  if (chatId && item.public_message_id) {
    try {
      await ctx.telegram.deleteMessage(chatId,Number(item.public_message_id));
      catalogNote='Katalog postidan olib tashlandi.';
    } catch(error) {
      console.error('Catalog post delete failed:',error);
      catalogNote='Katalog postini avtomatik o‘chirish imkoni bo‘lmadi; kanal admini qo‘lda olib tashlashi kerak.';
    }
  }
  await ctx.editMessageText(
    `✅ Kontent o‘chirildi: ${item.title} (${item.code}).\n${catalogNote}\n🔒 Shaxsiy arxivdagi video fayllar saqlanib qoldi.`
  );
});
bot.action('deletecancel',async ctx=>{
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q',{show_alert:true});
  await ctx.answerCbQuery('Bekor qilindi');
  return ctx.editMessageText('O‘chirish bekor qilindi.');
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
// Admin videoni botga yuboradi; bot uni arxiv kanaliga ko'chiradi.
const { showUploadContents } = registerContentHandlers({
  bot, isAdmin, pool, adminSession, config, Markup, homeKeyboard,
  catalogNotFound, publishCatalog, uniqueUploadCode,
  detectVideoQuality, extractVideoMetadata, escapeHtml, fitCaptionLines, formatDuration
});

registerCatalogHandlers({ bot, isAdmin, publishCatalog, contentByCode });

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

async function sendStats(ctx) {
  if (!isAdmin(ctx)) return ctx.reply('Ruxsat yo‘q.');
  const q=await Promise.all([
    pool.query("SELECT COUNT(*)::int n FROM media_variants WHERE status='available'"),
    pool.query("SELECT COUNT(*)::int n FROM contents WHERE type='movie'"),
    pool.query("SELECT COUNT(*)::int n FROM contents WHERE type='series'"),
    pool.query("SELECT COUNT(*)::int n FROM media_variants WHERE status IN ('draft','awaiting_video','error')"),
    pool.query('SELECT COUNT(*)::int n FROM users'),
    pool.query("SELECT COUNT(*)::int n,COALESCE(SUM(start_count),0)::int total FROM users WHERE started_at IS NOT NULL"),
    pool.query('SELECT COUNT(DISTINCT telegram_user_id)::int n,COALESCE(SUM(view_count),0)::int total FROM content_views'),
    pool.query("SELECT c.title,c.code,COUNT(DISTINCT v.telegram_user_id)::int AS viewers, COALESCE(SUM(v.view_count),0)::int AS plays FROM contents c JOIN content_views v ON v.content_id=c.id WHERE c.status='active' GROUP BY c.id ORDER BY viewers DESC,plays DESC LIMIT 10"),
    pool.query('SELECT COUNT(*)::int n FROM user_favorites'),
    pool.query(`WITH unit_flags AS (
      SELECT u.id,u.content_id,
        BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality))='720p') AS has_uzbek_720,
        BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek') AS has_uzbek,
        BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language)) IN ('english','ingliz','inglizcha')) AS has_english,
        BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language)) IN ('russian','rus','ruscha')) AS has_russian,
        BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality)) IN ('480p','360p')) AS has_lower
      FROM content_units u LEFT JOIN media_variants m ON m.content_unit_id=u.id
      WHERE u.unit_type IN ('movie_main','movie_part')
      GROUP BY u.id,u.content_id
    ), movie_flags AS (
      SELECT c.id,
        BOOL_AND(COALESCE(f.has_uzbek_720,FALSE)
          AND COALESCE(f.has_uzbek,FALSE)
          AND COALESCE(f.has_english,FALSE)
          AND COALESCE(f.has_russian,FALSE)
          AND COALESCE(f.has_lower,FALSE)) AS complete
      FROM contents c JOIN unit_flags f ON f.content_id=c.id
      WHERE c.status='active' AND c.type='movie'
      GROUP BY c.id
    )
    SELECT COUNT(*)::int n FROM movie_flags WHERE complete=TRUE`)
  ]);
  const top=q[7].rows.length ? q[7].rows.map((x,i)=>(i+1)+'. '+escapeHtml(x.title)+' · '+escapeHtml(x.code)+' — '+x.viewers+' odam / '+x.plays+' marta').join('\n') : 'Hozircha ko‘rishlar yo‘q.';
  await ctx.reply(
    '📊 <b>BEK KINO STATISTIKASI</b>\n\n'+
    '🎞 <b>Barcha yuklangan videolar:</b> '+q[0].rows[0].n+' ta\n'+
    '🎬 <b>Kinolar soni:</b> '+q[1].rows[0].n+' ta\n'+
    '📺 Seriallar soni: '+q[2].rows[0].n+' ta\n'+
    '✅ Talabga mos to‘liq yuklangan kinolar: '+q[9].rows[0].n+' ta\n'
    +'⏳ Yuklanmagan / xatoli video variantlari: '+q[3].rows[0].n+' ta\n\n'+
    '👥 Bazadagi foydalanuvchilar: '+q[4].rows[0].n+'\n'+
    '🆕 /start bosgan noyob odamlar: '+q[5].rows[0].n+'\n'+
    '🔁 Jami /start bosishlar: '+q[5].rows[0].total+'\n\n'+
    '❤️ Sevimlilarga qo‘shilganlar: '+q[8].rows[0].n+'\n'+
    '👥 Video olgan noyob foydalanuvchilar: '+q[6].rows[0].n+'\n'+
    '▶️ Jami video yuborishlar: '+q[6].rows[0].total+'\n\n'+
    '<b>🔥 TOP 10 ENG KO‘P KO‘RILGAN</b>\n'+top,
    {parse_mode:'HTML',...Markup.inlineKeyboard([
      [Markup.button.callback('📋 To‘liq yuklanganlar ro‘yxati','stats:complete:0')],
      [Markup.button.callback('🔄 Statistikani yangilash','admin:stats')],
      [Markup.button.callback('⬅️ Admin menyusi','admin:commands')]
    ])}
  );
}

async function showCompleteUploads(ctx,page=0) {
  if (!isAdmin(ctx)) return ctx.answerCbQuery('Ruxsat yo‘q.',{show_alert:true});
  const pageSize=15,offset=Math.max(0,page)*pageSize;
  const cte = `WITH unit_flags AS (
    SELECT u.id,u.content_id,
      BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality))='720p') AS has_uzbek_720,
      BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek') AS has_uzbek,
      BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language)) IN ('english','ingliz','inglizcha')) AS has_english,
      BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language)) IN ('russian','rus','ruscha')) AS has_russian,
      BOOL_OR(m.status='available' AND LOWER(BTRIM(m.language))='uzbek' AND LOWER(BTRIM(m.quality)) IN ('480p','360p')) AS has_lower
    FROM content_units u LEFT JOIN media_variants m ON m.content_unit_id=u.id
    WHERE u.unit_type IN ('movie_main','movie_part')
    GROUP BY u.id,u.content_id
  ), movie_flags AS (
    SELECT c.id,c.title,c.code,
      BOOL_AND(COALESCE(f.has_uzbek_720,FALSE)
        AND COALESCE(f.has_uzbek,FALSE)
        AND COALESCE(f.has_english,FALSE)
        AND COALESCE(f.has_russian,FALSE)
        AND COALESCE(f.has_lower,FALSE)) AS complete,
      COUNT(f.id)::int AS unit_count
    FROM contents c JOIN unit_flags f ON f.content_id=c.id
    WHERE c.status='active' AND c.type='movie'
    GROUP BY c.id,c.title,c.code
  )`;
  const [items,total]=await Promise.all([
    pool.query(cte+` SELECT c.id,c.title,c.code,c.unit_count,
      (SELECT COUNT(*)::int FROM media_variants m JOIN content_units u ON u.id=m.content_unit_id WHERE u.content_id=c.id AND m.status='available') AS video_count
      FROM movie_flags c WHERE c.complete=TRUE ORDER BY c.title LIMIT $1 OFFSET $2`,[pageSize,offset]),
    pool.query(cte+' SELECT COUNT(*)::int AS total FROM movie_flags WHERE complete=TRUE')
  ]);
  const count=Number(total.rows[0].total),pages=Math.max(1,Math.ceil(count/pageSize));
  if(!items.rowCount) {
    await ctx.answerCbQuery();
    return ctx.reply('📋 Hozircha barcha talablarga javob beradigan to‘liq yuklangan kino yo‘q.',Markup.inlineKeyboard([[Markup.button.callback('🔄 Statistikaga qaytish','admin:stats')],[Markup.button.callback('⬅️ Admin menyusi','admin:commands')]]));
  }
  const lines=items.rows.map((x,i)=>(offset+i+1)+'. '+'🎬 '+escapeHtml(x.title)+' · <code>'+escapeHtml(x.code)+'</code>\n   📂 '+x.unit_count+' qism · 🎞 '+x.video_count+' ta video').join('\n\n');
  const nav=[];
  if(page>0) nav.push(Markup.button.callback('⬅️ Oldingi',`stats:complete:${page-1}`));
  if((page+1)*pageSize<count) nav.push(Markup.button.callback('Keyingi ➡️',`stats:complete:${page+1}`));
  const rows=[]; if(nav.length) rows.push(nav);
  rows.push([Markup.button.callback('🔄 Statistikaga qaytish','admin:stats')],[Markup.button.callback('⬅️ Admin menyusi','admin:commands')]);
  await ctx.answerCbQuery();
  return ctx.reply('📋 <b>TO‘LIQ YUKLANGAN KINOLAR</b>\nJami: '+count+' ta · '+(page+1)+'/'+pages+'-sahifa\n\n'+lines,{parse_mode:'HTML',...Markup.inlineKeyboard(rows)});
}
bot.action(/^stats:complete:(\d+)$/,async ctx=>showCompleteUploads(ctx,Number(ctx.match[1])));
bot.command('stats',sendStats);

// Video arxivga botning /upload sessiyasi orqali ko'chiriladi va
// copyMessage qaytargan message_id bo'yicha bevosita bazaga bog'lanadi.

bot.catch((error,ctx)=>{
  console.error('Bot error:',error);
  if (ctx?.reply) ctx.reply('Xatolik yuz berdi. Keyinroq urinib ko‘ring.').catch(()=>{});
});
module.exports = { bot, channelDiagnostics, initializeAdminPassword };
