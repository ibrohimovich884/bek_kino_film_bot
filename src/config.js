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
const rawAdminIds = (process.env.ADMIN_IDS || '').split(',').map(v => v.trim()).filter(Boolean);
if (!rawAdminIds.length || rawAdminIds.some(v => !/^[0-9]+$/.test(v) || !Number.isSafeInteger(Number(v)))) {
  throw new Error('ADMIN_IDS must contain at least one valid numeric Telegram user ID');
}
const adminIds = [...new Set(rawAdminIds.map(Number))];
module.exports = {
  botToken: required('BOT_TOKEN'),
  databaseUrl: required('DATABASE_URL'),
  adminIds,
  archiveChannelId: optionalId('ARCHIVE_CHANNEL_ID'),
  catalogChannelId: optionalId('CATALOG_CHANNEL_ID'),
  catalogUrl: process.env.CATALOG_URL || '',
  subscriptionChannelId: optionalId('SUBSCRIPTION_CHANNEL_ID'),
  subscriptionUrl: process.env.SUBSCRIPTION_URL || '',
  botUsername: (process.env.BOT_USERNAME || '').replace(/^@/, '')
};
