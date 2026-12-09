-- Convert existing 1-10 scores to the new 1-5 scale and enforce it.
UPDATE content_ratings
SET rating = GREATEST(1, LEAST(5, ROUND(rating::numeric / 2)::smallint))
WHERE rating > 5;

ALTER TABLE content_ratings
  DROP CONSTRAINT IF EXISTS content_ratings_rating_check;

ALTER TABLE content_ratings
  DROP CONSTRAINT IF EXISTS content_ratings_rating_1_to_5;

ALTER TABLE content_ratings
  ADD CONSTRAINT content_ratings_rating_1_to_5
  CHECK (rating BETWEEN 1 AND 5);
