// Oddiy foydalanuvchidan kelgan matnni kino kodi qidiruviga yo‘naltirish.
// Adminning matnli jarayonlari bot.js middleware ichida avval qayta ishlanadi.
module.exports = async function handleCatalogSearch(ctx,{ touchUser, checkSubscription, search }) {
  await touchUser(ctx);
  if (!(await checkSubscription(ctx,ctx.message.text.trim()))) return;
  return search(ctx,ctx.message.text);
};
