-- Rest timer defaults, in seconds. A plan item's rest_seconds still overrides
-- the between-sets rest for that exercise.
ALTER TABLE profiles
  ADD COLUMN rest_sets integer NOT NULL DEFAULT 60 CHECK (rest_sets BETWEEN 0 AND 1800),
  ADD COLUMN rest_exercises integer NOT NULL DEFAULT 120 CHECK (rest_exercises BETWEEN 0 AND 1800);
