-- Posters are optional during movie/series creation.
ALTER TABLE contents ALTER COLUMN poster_file_id DROP NOT NULL;
