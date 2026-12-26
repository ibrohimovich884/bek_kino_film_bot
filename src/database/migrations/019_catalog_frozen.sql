-- Admin "Maqola joylamaslik" ni tanlasa, video yuklash katalog postini avtomatik o'zgartirmaydi.
ALTER TABLE contents ADD COLUMN IF NOT EXISTS catalog_frozen BOOLEAN NOT NULL DEFAULT FALSE;
