const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');
const config = require('./config');

const pool = new Pool({
  connectionString: config.databaseUrl,
  ssl: { rejectUnauthorized: false },
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000
});

pool.on('error', error => console.error('PostgreSQL pool error:', error));

async function initDatabase() {
  const client = await pool.connect();
  const migrationLockId = 2026120701;

  try {
    await client.query('SELECT pg_advisory_lock($1)', [migrationLockId]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const migrationsDir = path.join(__dirname, 'database', 'migrations');
    const migrations = fs.readdirSync(migrationsDir)
      .filter(file => /^\\d+_[a-z0-9_-]+\\.sql$/i.test(file))
      .sort();

    for (const file of migrations) {
      const applied = await client.query(
        'SELECT 1 FROM schema_migrations WHERE version=$1',
        [file]
      );
      if (applied.rowCount) continue;

      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      console.log(`Applying database migration: ${file}`);
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query(
          'INSERT INTO schema_migrations (version) VALUES ($1)',
          [file]
        );
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file} failed: ${error.message}`, { cause: error });
      }
    }
  } finally {
    try {
      await client.query('SELECT pg_advisory_unlock($1)', [migrationLockId]);
    } finally {
      client.release();
    }
  }
}

async function checkDatabase() {
  await pool.query('SELECT 1');
  return true;
}

module.exports = { pool, initDatabase, checkDatabase };
