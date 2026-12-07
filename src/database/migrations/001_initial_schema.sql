CREATE TABLE IF NOT EXISTS contents (
  id INTEGER PRIMARY KEY,
  code VARCHAR(8) NOT NULL UNIQUE CHECK (code ~ '^[0-9]{1,8}$'),
  type TEXT NOT NULL CHECK (type IN ('movie', 'series')),
  title TEXT NOT NULL,
  original_title TEXT,
  poster_file_id TEXT NOT NULL,
  year SMALLINT,
  country TEXT,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft','active','archived')),
  public_chat_id BIGINT,
  public_message_id BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS categories (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS content_categories (
  content_id INTEGER NOT NULL REFERENCES contents(id) ON DELETE CASCADE,
  category_id BIGINT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  PRIMARY KEY (content_id, category_id)
);
CREATE TABLE IF NOT EXISTS content_units (
  id BIGSERIAL PRIMARY KEY,
  content_id INTEGER NOT NULL REFERENCES contents(id) ON DELETE CASCADE,
  unit_type TEXT NOT NULL CHECK (unit_type IN ('movie_main','movie_part','episode')),
  season_number INTEGER,
  episode_number INTEGER,
  part_number INTEGER,
  title TEXT,
  duration_minutes INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS media_variants (
  id BIGSERIAL PRIMARY KEY,
  content_unit_id BIGINT NOT NULL REFERENCES content_units(id) ON DELETE CASCADE,
  upload_code VARCHAR(12) NOT NULL UNIQUE,
  language TEXT NOT NULL,
  quality TEXT NOT NULL,
  source_chat_id BIGINT,
  source_message_id BIGINT,
  file_size_bytes BIGINT,
  file_size_mb NUMERIC(12,2),
  status TEXT NOT NULL DEFAULT 'awaiting_video'
    CHECK (status IN ('draft','awaiting_video','available','error')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (content_unit_id, language, quality)
);
CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  telegram_user_id BIGINT NOT NULL UNIQUE,
  first_name TEXT,
  username TEXT,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS search_logs (
  id BIGSERIAL PRIMARY KEY,
  telegram_user_id BIGINT NOT NULL,
  content_id INTEGER REFERENCES contents(id) ON DELETE SET NULL,
  searched_value TEXT NOT NULL,
  found BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS channels (
  purpose TEXT PRIMARY KEY CHECK (purpose IN ('private_archive','public_catalog','required_subscription')),
  chat_id BIGINT NOT NULL,
  username TEXT,
  invite_link TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE TABLE IF NOT EXISTS admin_sessions (
  telegram_user_id BIGINT PRIMARY KEY,
  step TEXT NOT NULL,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_contents_title ON contents USING gin (to_tsvector('simple', title));
CREATE INDEX IF NOT EXISTS idx_contents_code ON contents(code);
CREATE INDEX IF NOT EXISTS idx_units_content ON content_units(content_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_variants_unit ON media_variants(content_unit_id, status);
CREATE INDEX IF NOT EXISTS idx_search_logs_created ON search_logs(created_at);

-- Mavjud bazalar uchun xavfsiz migratsiya
ALTER TABLE media_variants ADD COLUMN IF NOT EXISTS file_size_bytes BIGINT;
ALTER TABLE media_variants ADD COLUMN IF NOT EXISTS file_size_mb NUMERIC(12,2);


-- Video texnik metadata'si (eski bazalar uchun ham xavfsiz)
ALTER TABLE media_variants ADD COLUMN IF NOT EXISTS video_width INTEGER;
ALTER TABLE media_variants ADD COLUMN IF NOT EXISTS video_height INTEGER;
ALTER TABLE media_variants ADD COLUMN IF NOT EXISTS duration_seconds INTEGER;
ALTER TABLE media_variants ADD COLUMN IF NOT EXISTS mime_type TEXT;
ALTER TABLE media_variants ADD COLUMN IF NOT EXISTS file_name TEXT;
ALTER TABLE media_variants ADD COLUMN IF NOT EXISTS fps NUMERIC(7,3);
