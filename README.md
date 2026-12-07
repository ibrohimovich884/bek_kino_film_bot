# BEK_KINO_FILM

Node.js + Telegraf + PostgreSQL asosidagi kino/serial Telegram bot.

## Ishga tushirish

1. Node.js 20+ o'rnating.
2. Repository'ni clone qiling.
3. `npm install` bajaring.
4. `.env.example` faylidan `.env` yarating va qiymatlarni kiriting.
5. Neon PostgreSQL bazasini yarating va `DATABASE_URL` ni sozlang.
6. `ADMIN_IDS` ichiga o'zingizning Telegram numeric ID'ingizni kiriting (vergul bilan bir nechta admin berish mumkin).
7. Botni arxiv kanaliga administrator qiling. Video kanal postlarini olish uchun bot admin bo'lishi shart.
8. Botga katalog kanalida post yuborish huquqini bering.
9. Majburiy obuna kanalida botga administrator huquqini bering (obunani tekshirish uchun).
10. `npm start` bilan ishga tushiring.

## Render (bepul Web Service)

- Service type: **Web Service**.
- Build Command: `npm install`.
- Start Command: `npm start`.
- Environment: yuqoridagi `.env.example` dagi barcha kerakli qiymatlarni Render Environment Variables bo'limiga kiriting.
- Bot HTTP serverni `0.0.0.0` manzilida Render bergan `PORT` orqali ochadi. Tekshirish manzili: `/health`.
- Render'da ayni BOT_TOKEN bilan boshqa faol bot nusxasi ishlamasin.

Bot ishga tushganda `src/database/schema.sql` migratsiyasini avtomatik bajaradi.

## Admin buyruqlari

- `/add` — film yoki serial yaratish.
- `/confirm` — yangi kontentni tasdiqlash.
- `/addunit CONTENT_CODE part PART_NUMBER` — film qismi qo'shish.
- `/addunit CONTENT_CODE episode SEASON_NUMBER EPISODE_NUMBER` — serial epizodi qo'shish.
- `/upload` — kontent, qism, til va sifatni tanlab videoni botga yuborish. Bot uni arxivga joylaydi va katalog postini yangilaydi.\n- `/stats` — statistika.
- `/checkchannels` — botning kanal huquqlarini tekshirish.
- `/cancel` — joriy qo'shish yoki upload jarayonini bekor qilish.
- `/publish KOD` — katalog kanalidagi kontent postini qo‘lda yangilash.
- `/checkchannels` — botning kanal huquqlarini tekshirish.

## Video arxiviga joylash

Admin `/upload` buyrug'i orqali kontent, qism, til va sifatni tanlaydi, so'ng videoni botga yuboradi. Bot videoni yopiq arxiv kanaliga kod bilan ko'chiradi, Telegram bergan fayl hajmini bayt va MB ko'rinishida bazaga yozadi hamda katalog kanalidagi postni yangilaydi. Eski usuldagi upload kodini qo'lda ishlatish ham saqlangan.
Video bot serveriga yuklab olinmaydi. Bot admin yuborgan video xabarini `copyMessage` bilan arxiv kanaliga ko‘chiradi va qaytgan xabar ID sini bazaga yozadi. Upload jarayoni `/upload` orqali boshqariladi; caption yoki maxsus kod talab qilinmaydi. Video sifati Telegram metadata’sidagi eni/balandligidan aniqlanadi, aniqlanmasa admin’dan qo‘lda so‘raladi.

## Kanal ishlamasa

- Bot arxiv kanalida administrator ekanini tekshiring.
- Botda `/checkchannels` buyrug'ini yuboring; uchala kanal holatini ko'rsatadi.
- `/upload` jarayonida tanlovlarni tugatgach, videoni botning shaxsiy chatiga `Video` yoki video fayl (`Document`) sifatida yuboring. Caption yoki upload kodi kerak emas.
- Bot doimiy ishlayotgan bo'lishi va polling/webhook rejimida faqat bitta faol nusxa ishlashi kerak.

## Eslatma

- `.env` va bot tokenini GitHub'ga yubormang.
- Faqat tarqatish huquqi mavjud kontentni joylang.
- Bot admin yuborgan videoni o‘zi arxiv kanaliga ko‘chiradi; arxiv kanalidagi eski caption-kod usuli ishlatilmaydi.
