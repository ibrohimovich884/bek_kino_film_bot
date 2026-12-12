-- New records default to draft so the admin completion queue can pick them up.
-- The bot explicitly promotes complete entries to active.
ALTER TABLE contents ALTER COLUMN status SET DEFAULT 'draft';
