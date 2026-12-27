# BEK_KINO_FILM

Node.js + Telegraf + PostgreSQL asosidagi kino/serial Telegram bot.

## Ishga tushirish

1. Node.js 20+ o'rnating.
2. Repository'ni clone qiling.
3. `npm install` bajaring.
4. `.env.example` faylidan `.env` yarating va qiymatlarni kiriting.
5. Neon PostgreSQL bazasini yarating va `DATABASE_URL` ni sozlang.
6. `ADMIN_PASSWORD` ga 8–64 belgili admin parolini kiriting. Botga shaxsiy chatda `/admin` yuborib kirasiz.
7. Botni arxiv kanaliga administrator qiling (videoni ko‘chirish uchun).
8. Katalog kanalidan foydalansangiz, botga post yuborish huquqini bering.
9. Majburiy obuna kanallari admin paneldagi “📢 Obuna kanallari” (`/channels`) orqali qo‘shiladi; bot har bir kanalda administrator bo‘lishi shart. Eski `SUBSCRIPTION_CHANNEL_ID` + `SUBSCRIPTION_URL` birinchi ishga tushirishda bir marta ko‘chiriladi.
10. `npm start` bilan ishga tushiring.

## Render (bepul Web Service)

- Service type: **Web Service**.
- Build Command: `npm install`.
- Start Command: `npm start`.
- Environment: `BOT_TOKEN`, `DATABASE_URL`, `ADMIN_PASSWORD` (birinchi ishga tushirishda) va `ARCHIVE_CHANNEL_ID` majburiy. `CATALOG_CHANNEL_ID`, `CATALOG_URL`, `SUBSCRIPTION_CHANNEL_ID`, `SUBSCRIPTION_URL`, `BOT_USERNAME` ixtiyoriy. `CATALOG_URL` katalog kanalining ochiq havolasi yoki private invite linki; ochiq kanal bo‘lsa username orqali avtomatik aniqlanishi mumkin.
- Bot HTTP serverni `0.0.0.0` manzilida Render bergan `PORT` orqali ochadi. `/health` — liveness, `/ready` — migratsiyalar va Telegram bot ishga tushganidan keyingi readiness tekshiruvi.
- Bepul Web Service 15 daqiqa HTTP so‘rov kelmasa uxlaydi va polling to‘xtaydi. Uptime xizmati bilan `/health` manzilini har 10 daqiqada chaqirib turing.
- Render'da ayni BOT_TOKEN bilan boshqa faol bot nusxasi ishlamasin.

Bot ishga tushganda `src/database/migrations/` ichidagi versiyalangan SQL migratsiyalarni avtomatik bajaradi. Qo‘llangan migratsiyalar `schema_migrations` jadvalida saqlanadi.

## Premium obuna (Telegram Stars)

- Bepul: kuniga 3 ta kino (Toshkent vaqti). Bugun olingan kinoni qayta olish sanalmaydi.
- Premium: 30 kun — 2 ⭐, 90 kun — 5 ⭐; cheksiz kino, majburiy kanal obunasisiz. Avtomatik yangilanmaydi.
- Narx va limit: `src/services/premiumPlans.js`.
- Foydalanuvchi: `/premium`, `/terms`, `/paysupport`. Admin: `/refund TOLOV_KODI`.
- `SUPPORT_USERNAME` ga to‘lov bo‘yicha murojaat qabul qiladigan username kiriting.

## Admin buyruqlari

Buyruqlar bot bilan shaxsiy chatda, avval `/admin` orqali admin rejimiga kirgandan keyin ishlatiladi.

### Kirish va xavfsizlik
- `/admin` — admin rejimiga kirish.
- `/logout` — admin rejimidan chiqish.
- `/setadminpassword` — admin parolini almashtirish.

### Kino va video boshqaruvi
- `/add` — yangi film yoki serial yaratish.
- `/confirm` — kiritilgan kontent qoralamasini tasdiqlash.
- `/addunit KOD part QISM` — filmga yangi qism qo‘shish.
- `/addunit KOD episode FASL EPIZOD` — serialga epizod qo‘shish.
- `/upload` — kino/serialni tanlab video yuklash; film tanlanganda yangi qism ham qo‘shish mumkin.
- `/delete KOD` — kontentni foydalanuvchilardan yashirib, katalog postini olib tashlash; arxivdagi videolar saqlanadi.

### Katalog va nazorat
- `/publish KOD` — katalog postini qo‘lda yangilash yoki joylash.
- `/checkchannels` — arxiv, katalog va obuna kanallari huquqlarini tekshirish.
- `/stats` — statistika va to‘liq yuklangan kinolar ro‘yxati.
- `/cancel` — joriy admin jarayonini bekor qilish.

**Admin menyusidagi “Yetishmayotgan qismlar”** bo‘limi poster, metadata va video variantlarini to‘ldirish uchun. “Buyruqlar” bo‘limida shu ro‘yxat bot ichida ham ko‘rsatiladi.

## Video arxiviga joylash

Admin `/upload` orqali kontent, qism va tilni tanlaydi. So‘ng video yuboradi. Bot sifatni Telegram metadata’sidan aniqlaydi; metadata bo‘lmasa sifatni qo‘lda so‘raydi. Bot videoni yopiq arxiv kanaliga kino nomi, kino kodi, alohida video kodi, qism/epizod, til, sifat, o‘lcham, davomiylik, fayl hajmi va mavjud format ma’lumotlari yozilgan caption bilan ko‘chiradi. Texnik ma’lumotlarni bazada ham saqlaydi. FPS Telegram metadata’sida berilmagani uchun hozircha aniqlanmagan deb ko‘rsatiladi.
Video bot serveriga yuklab olinmaydi. Bot admin yuborgan video xabarini `copyMessage` bilan arxiv kanaliga ko‘chiradi va qaytgan xabar ID sini bazaga yozadi. Upload jarayoni `/upload` orqali boshqariladi; caption yoki maxsus kod talab qilinmaydi. Video sifati Telegram metadata’sidagi eni/balandligidan aniqlanadi, aniqlanmasa admin’dan qo‘lda so‘raladi.

## Kanal ishlamasa

- Bot arxiv kanalida administrator ekanini tekshiring.
- Botda `/checkchannels` buyrug'ini yuboring; uchala kanal holatini ko'rsatadi.
- `/upload` jarayonida tanlovlarni tugatgach, videoni botning shaxsiy chatiga `Video` yoki video fayl (`Document`) sifatida yuboring. Caption yoki upload kodi kerak emas.
- Bot doimiy ishlayotgan bo‘lishi va ayni token bilan faqat bitta faol polling nusxasi ishlashi kerak.

## Eslatma

- `.env` va bot tokenini GitHub'ga yubormang.
- Faqat tarqatish huquqi mavjud kontentni joylang.
- Bot admin yuborgan videoni o‘zi arxiv kanaliga ko‘chiradi; arxiv kanalidagi eski caption-kod usuli ishlatilmaydi.


## Arxitektura va testlar

- Modulli monolit: `src/services/` biznes amallari, `src/repositories/` ma'lumotlar bazasi kirish qatlami, `src/keyboards/` Telegram menyulari, `src/utils/` sof yordamchi funksiyalar uchun.
- Arxitektura qarorlari: `ARCHITECTURE.md`.
- Unit testlarni ishga tushirish: `npm test`.
- Yangi DB o‘zgarishlari uchun yangi raqamlangan migration fayl qo‘shiladi; qo‘llangan migration fayllarini qayta tahrirlamang.

## Statistika va kontent himoyasi

- Har bir muvaffaqiyatli video yuborishdan keyin kino bo‘yicha foydalanuvchi va yuborish soni qayd etiladi. Bir foydalanuvchi bir kinoni qayta olsa, noyob odamlar soni oshmaydi, yuborishlar soni oshadi.
- `/start` bosgan noyob foydalanuvchilar va jami bosishlar alohida hisoblanadi. Yangi hisoblagich ishga tushirilgandan keyingi bosishlar sanaladi.
- Bot foydalanuvchiga videoni `protect_content` bilan yuboradi: Telegram ichida forward qilish va saqlash cheklanadi. Bu tashqi qurilmada ekran yozib olishni to‘liq to‘xtatmaydi.
- Katalog kanaliga yangi joylanadigan poster postlari ham himoyalangan. Avval joylangan postlarning himoya holati avtomatik o‘zgarmaydi.
- Telegram Bot API foydalanuvchi videoni haqiqatan ko‘rganini yoki oxirigacha tomosha qilganini bildirmaydi. Shu sababli statistika videoni botdan muvaffaqiyatli olgan odamlar va yuborishlar sonini ko‘rsatadi.
