-- Draft content can be stored before its poster is ready.
-- The bot keeps drafts hidden until the poster and completion workflow are done.
ALTER TABLE contents ALTER COLUMN poster_file_id DROP NOT NULL;
