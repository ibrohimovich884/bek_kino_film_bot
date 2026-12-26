const server = require('./server');
const config = require('./config');
const { pool, initDatabase } = require('./db');
const { bot, channelDiagnostics } = require('./bot');
const { createAdminPasswordService } = require('./services/adminPasswordService');
const { slugify } = require('./utils');
const { seedDefaultCategories } = require('./database/seed');

const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
const adminPasswordService = createAdminPasswordService({ pool, config });

async function launchBotWithRetry() {
  let delay = 5000;

  while (true) {
    try {
      await bot.launch({ allowedUpdates: ['message', 'callback_query', 'channel_post'] });
      server.setReady(true);
      console.log('BEK_KINO_FILM bot ishga tushdi.');
      console.log('Kanal diagnostikasi:\n' + await channelDiagnostics());
      return;
    } catch (error) {
      console.error(
        `Telegram ulanish xatosi. ${delay / 1000} soniyadan keyin qayta uriniladi:`,
        error.message
      );
      await sleep(delay);
      delay = Math.min(delay * 2, 60000);
    }
  }
}

async function start() {
  await initDatabase();
  await adminPasswordService.initialize();
  await seedDefaultCategories(pool, slugify);
  await launchBotWithRetry();
}

async function shutdown(signal) {
  console.log(`${signal} qabul qilindi. Xizmat to‘xtatilmoqda...`);
  server.setReady(false);
  try {
    bot.stop(signal);
  } catch (error) {
    console.error('Bot shutdown error:', error.message);
  }

  server.close(async () => {
    try {
      await pool.end();
    } finally {
      console.log('HTTP server va PostgreSQL pool yopildi.');
      process.exit(0);
    }
  });
}

start().catch(error => {
  console.error('Application startup error:', error);
  process.exit(1);
});

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));

module.exports = { start, launchBotWithRetry };
