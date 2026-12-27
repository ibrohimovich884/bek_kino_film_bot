require('dotenv').config();

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Environment variable ${name} is required`);
  return value;
}
function optionalId(name) {
  const raw = process.env[name];
  if (!raw) return null;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed)) throw new Error(`${name} must be a numeric Telegram chat ID`);
  return parsed;
}
module.exports = {
  botToken: required('BOT_TOKEN'),
  databaseUrl: required('DATABASE_URL'),
  archiveChannelId: optionalId('ARCHIVE_CHANNEL_ID'),
  catalogChannelId: optionalId('CATALOG_CHANNEL_ID'),
  catalogUrl: process.env.CATALOG_URL || '',
  subscriptionChannelId: optionalId('SUBSCRIPTION_CHANNEL_ID'),
  subscriptionUrl: process.env.SUBSCRIPTION_URL || '',
  botUsername: (process.env.BOT_USERNAME || '').replace(/^@/, ''),
  supportUsername: (process.env.SUPPORT_USERNAME || '').replace(/^@/, ''),
  adminPassword: process.env.ADMIN_PASSWORD || ''
};
