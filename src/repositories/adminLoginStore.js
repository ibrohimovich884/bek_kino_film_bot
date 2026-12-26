// Set'ga o'xshash ombor: tekshiruv xotiradan (tez), o'zgarishlar bazaga ham yoziladi.
const TTL_MS = 12 * 60 * 60 * 1000;

function createAdminLoginStore(pool) {
  const logins = new Map();

  return {
    async load() {
      const result = await pool.query('SELECT telegram_user_id,expires_at FROM admin_logins WHERE expires_at>NOW()');
      for (const row of result.rows) {
        logins.set(Number(row.telegram_user_id), new Date(row.expires_at).getTime());
      }
    },
    has(id) {
      return (logins.get(id) || 0) > Date.now();
    },
    async add(id) {
      const expires = Date.now() + TTL_MS;
      await pool.query(
        'INSERT INTO admin_logins (telegram_user_id,expires_at) VALUES ($1,$2) ON CONFLICT (telegram_user_id) DO UPDATE SET expires_at=EXCLUDED.expires_at',
        [id, new Date(expires)]
      );
      logins.set(id, expires);
    },
    async delete(id) {
      logins.delete(id);
      await pool.query('DELETE FROM admin_logins WHERE telegram_user_id=$1', [id]);
    },
    // Parol almashganda boshqa barcha adminlar chiqariladi.
    async deleteOthers(id) {
      for (const other of [...logins.keys()]) if (other !== id) logins.delete(other);
      await pool.query('DELETE FROM admin_logins WHERE telegram_user_id<>$1', [id]);
    }
  };
}

module.exports = { createAdminLoginStore };
