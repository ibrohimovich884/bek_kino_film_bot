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
    const username = config.botUsername || bot.botInfo?.username || '';

    const caption = [
      `🎬 <b>${escapeHtml(content.title)}</b>`,
      '',
      content.year ? `📅 ${content.year}` : null,
      content.categories?.length ? `🏷 ${content.categories.map(escapeHtml).join(', ')}` : null,
      languages ? `🌐 ${languages.split(', ').map(escapeHtml).join(', ')}` : `🌐 Video tayyorlanmoqda`,
      qualities ? `🎞 ${qualities.split(', ').map(escapeHtml).join(', ')}` : null,
      '',
      `🔢 Kino kodi: <code>${escapeHtml(content.code)}</code>`,
      username ? `🤖 <a href="https://t.me/${username}?start=${encodeURIComponent(content.code)}">@${escapeHtml(username)}</a>` : null
    ].filter(line => line !== null).join('\n');

    const extra = { parse_mode: 'HTML', protect_content: true };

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
