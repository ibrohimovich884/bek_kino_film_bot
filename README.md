# BEK_KINO_FILM

Node.js + Telegraf + PostgreSQL asosidagi kino/serial Telegram bot.

## Ishga tushirish

1. Node.js 20+ o'rnating.
2. Repository'ni clone qiling.
3. `npm install` bajaring.
4. `.env.example` faylidan `.env` yarating va qiymatlarni kiriting.
5. Neon PostgreSQL bazasini yarating va `DATABASE_URL` ni sozlang.
6. Botni arxiv kanaliga administrator qiling.
7. Botga katalog kanalida post yuborish huquqini bering.
8. Botga majburiy obuna kanalida administrator huquqini bering.
9. `npm start` bilan ishga tushiring.

Bot ishga tushganda `src/database/schema.sql` migratsiyasini avtomatik bajaradi.

## Admin buyruqlari

- `/add` — film yoki serial yaratish.
- `/confirm` — yangi kontentni tasdiqlash.
- `/addunit CONTENT_CODE part PART_NUMBER` — film qismi qo'shish.
- `/addunit CONTENT_CODE episode SEASON_NUMBER EPISODE_NUMBER` — serial epizodi qo'shish.
- `/addvariant CONTENT_CODE UNIT_ID LANGUAGE QUALITY` — video variant qo'shish.
- `/stats` — statistika.
- `/cancel` — joriy qo'shish jarayonini bekor qilish.

## Video arxiviga joylash

Har bir video varianti uchun alohida upload kodi yaratiladi. Admin videoni yopiq arxiv kanaliga
caption sifatida aynan shu kod bilan yuboradi. Bot kanal postini topib variantga bog'laydi.
Video bot serveriga yuklanmaydi; foydalanuvchiga `copyMessage` bilan yuboriladi.

## Eslatma

- `.env` va bot tokenini GitHub'ga yubormang.
- Faqat tarqatish huquqi mavjud kontentni joylang.
- Bot kanal postlarini qabul qilishi uchun doimiy ishlaydigan hostingda ishlashi kerak.
