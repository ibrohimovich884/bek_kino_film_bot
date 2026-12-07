const DEFAULT_CATEGORIES = [
  'Jangari', 'Komediya', 'Drama', 'Fantastika', 'Sarguzasht',
  'Qo‘rqinchli', 'Romantika', 'Multfilm', 'Anime', 'Hujjatli', 'Oilaviy'
];

async function seedDefaultCategories(pool, slugify) {
  for (const name of DEFAULT_CATEGORIES) {
    await pool.query(
      'INSERT INTO categories (name,slug) VALUES ($1,$2) ON CONFLICT (name) DO NOTHING',
      [name, slugify(name)]
    );
  }
}

module.exports = { DEFAULT_CATEGORIES, seedDefaultCategories };
