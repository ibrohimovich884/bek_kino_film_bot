function createUserRepository(pool) {
  async function touch({ telegramUserId, firstName, username }) {
    await pool.query(
      `INSERT INTO users (telegram_user_id,first_name,username) VALUES ($1,$2,$3)
       ON CONFLICT (telegram_user_id) DO UPDATE SET
         first_name=EXCLUDED.first_name,username=EXCLUDED.username,last_seen_at=NOW()`,
      [telegramUserId, firstName || null, username || null]
    );
  }

  async function registerStart({ telegramUserId, firstName, username }) {
    await pool.query(
      `INSERT INTO users (telegram_user_id,first_name,username,started_at,start_count)
       VALUES ($1,$2,$3,NOW(),1)
       ON CONFLICT (telegram_user_id) DO UPDATE SET
         first_name=EXCLUDED.first_name,username=EXCLUDED.username,
         last_seen_at=NOW(),started_at=COALESCE(users.started_at,NOW()),
         start_count=users.start_count+1`,
      [telegramUserId, firstName || null, username || null]
    );
  }

  async function logSearch({ telegramUserId, contentId, searchedValue, found }) {
    await pool.query(
      'INSERT INTO search_logs (telegram_user_id,content_id,searched_value,found) VALUES ($1,$2,$3,$4)',
      [telegramUserId, contentId || null, searchedValue, Boolean(found)]
    );
  }

  return { touch, registerStart, logSearch };
}

module.exports = { createUserRepository };
