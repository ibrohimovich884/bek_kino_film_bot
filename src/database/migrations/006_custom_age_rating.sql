-- Allow custom age labels such as 14+, PG-13, or TV-MA.
ALTER TABLE contents DROP CONSTRAINT IF EXISTS contents_age_rating_format;
ALTER TABLE contents ADD CONSTRAINT contents_age_rating_length CHECK (age_rating IS NULL OR length(age_rating) <= 10) NOT VALID;
