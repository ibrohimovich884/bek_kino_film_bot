function createChannelRepository(pool) {
  async function list() {
    const result = await pool.query('SELECT chat_id,url,title FROM required_channels ORDER BY created_at,chat_id');
    return result.rows;
  }

  async function save({ chatId, url, title }) {
    await pool.query(
      `INSERT INTO required_channels (chat_id,url,title) VALUES ($1,$2,$3)
       ON CONFLICT (chat_id) DO UPDATE SET url=EXCLUDED.url,title=EXCLUDED.title`,
      [chatId, url, title]
    );
  }

  async function remove(chatId) {
    const result = await pool.query('DELETE FROM required_channels WHERE chat_id=$1', [chatId]);
    return result.rowCount > 0;
  }

  // Eski SUBSCRIPTION_* sozlamasi bazaga faqat bir marta ko'chiriladi,
  // shunda admin o'chirgan kanal qayta paydo bo'lmaydi.
  async function importFromEnv({ chatId, url }) {
    if (!chatId || !url) return;
    const marker = await pool.query(
      "INSERT INTO bot_settings (setting_key,setting_value) VALUES ('subscription_env_imported','1') ON CONFLICT (setting_key) DO NOTHING"
    );
    if (marker.rowCount) await save({ chatId, url, title: 'Kanal' });
  }

  return { list, save, remove, importFromEnv };
}

module.exports = { createChannelRepository };
