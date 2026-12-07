function createCatalogService({ pool, config, bot, Markup, escapeHtml, fitCaptionLines }) {
  async function contentByCode(code) {
    const result = await pool.query(
      `SELECT c.*,COALESCE(array_agg(DISTINCT cat.name) FILTER (WHERE cat.name IS NOT NULL),'{}') categories
       FROM contents c LEFT JOIN content_categories cc ON cc.content_id=c.id
       LEFT JOIN categories cat ON cat.id=cc.category_id
       WHERE c.code=$1 AND c.status='active' GROUP BY c.id`,
      [code]
    );
    return result.rows[0] || null;
  }

  async function publishCatalog(contentId) {
    if (!config.catalogChannelId) {
      return { published: false, reason: 'CATALOG_CHANNEL_ID sozlanmagan' };
    }

    const contentResult = await pool.query(
      `SELECT c.*,COALESCE(array_agg(DISTINCT cat.name) FILTER (WHERE cat.name IS NOT NULL),'{}') categories
       FROM contents c LEFT JOIN content_categories cc ON cc.content_id=c.id
       LEFT JOIN categories cat ON cat.id=cc.category_id WHERE c.id=$1 GROUP BY c.id`,
      [contentId]
    );
    const content = contentResult.rows[0];
    if (!content) throw new Error('Kontent bazadan topilmadi.');

    const variantsResult = await pool.query(
      `SELECT DISTINCT language,quality,file_size_mb
       FROM media_variants m JOIN content_units u ON u.id=m.content_unit_id
       WHERE u.content_id=$1 AND m.status='available' ORDER BY language,quality`,
      [contentId]
    );

    const languages = [...new Set(variantsResult.rows.map(item => item.language))].join(', ');
    const qualities = [...new Set(variantsResult.rows.map(item => item.quality))].join(', ');
    const variants = variantsResult.rows.map(item =>
      `• ${item.language} · ${item.quality}${item.file_size_mb !== null
        ? ` · ${Number(item.file_size_mb).toLocaleString('en-US')} MB` : ''}`
    ).join('\n');

    const caption = fitCaptionLines([
      `🎬 ${content.title}`,
      content.year ? `📅 ${content.year}` : null,
      `🏷 ${content.categories.join(', ')}`,
      `🌐 ${languages || 'Video tayyorlanmoqda'}`,
      qualities ? `🎞 ${qualities}` : null,
      variants ? `📦 Hajmi:\n${variants}` : null,
      `🔢 Kod: ${content.code}`
    ], 1024);

    const username = config.botUsername || bot.botInfo?.username || '';
    const extra = username
      ? Markup.inlineKeyboard([[
          Markup.button.url('🤖 Botda ochish', `https://t.me/${username}?start=${content.code}`)
        ]])
      : {};

    if (content.public_message_id) {
      await bot.telegram.editMessageCaption(
        config.catalogChannelId,
        Number(content.public_message_id),
        undefined,
        caption,
        extra
      );
      return { published: true, updated: true };
    }

    const sent = await bot.telegram.sendPhoto(
      config.catalogChannelId,
      content.poster_file_id,
      { caption, ...extra }
    );
    await pool.query(
      'UPDATE contents SET public_chat_id=$1,public_message_id=$2 WHERE id=$3',
      [sent.chat.id, sent.message_id, contentId]
    );
    return { published: true, updated: false, messageId: sent.message_id };
  }

  return { contentByCode, publishCatalog };
}

module.exports = { createCatalogService };
