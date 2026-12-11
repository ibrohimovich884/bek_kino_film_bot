-- Restore the required poster constraint for all existing databases.
ALTER TABLE contents ALTER COLUMN poster_file_id SET NOT NULL;
