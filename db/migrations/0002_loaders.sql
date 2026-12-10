-- SetStack schema v2: equipment loaders, gym setup, per-user exercise settings,
-- offline-friendly plan ids, and a starter exercise library.

-- Each exercise picks the diagram used to load its weight.
--   barbell, smith: weight = bar + plates (both sides)
--   pin, cable:     weight = the stack weight at the pin
--   dumbbell:       weight = one dumbbell (per hand)
--   bodyweight:     weight = added load (negative when assisted)
--   dial:           anything else, a plain number
ALTER TABLE exercises DROP COLUMN equipment;
ALTER TABLE exercises
  ADD COLUMN loader text NOT NULL DEFAULT 'dial'
    CHECK (loader IN ('barbell', 'smith', 'pin', 'cable', 'dumbbell', 'bodyweight', 'dial')),
  -- Overrides for the gym defaults, e.g. {"attachment": "rope"}, {"barKg": 10}, {"single": true}
  ADD COLUMN loader_config jsonb NOT NULL DEFAULT '{}';

-- The gym a person trains at: bar weights, plates and dumbbells on hand, pin steps.
ALTER TABLE profiles ADD COLUMN gym jsonb NOT NULL DEFAULT '{
  "barKg": 20, "smithBarKg": 15,
  "plates": [25, 20, 15, 10, 5, 2.5, 1.25],
  "dumbbells": [2.5, 5, 7.5, 10, 12.5, 15, 17.5, 20, 22.5, 25, 27.5, 30, 32.5, 35, 37.5, 40],
  "pinStep": 5, "pinCount": 20, "pinAddon": 2.5,
  "cableStep": 2.5, "cableCount": 20
}';

-- A person's own settings for any exercise, including shared library ones.
CREATE TABLE exercise_prefs (
  user_id       text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  exercise_id   uuid NOT NULL REFERENCES exercises(id) ON DELETE CASCADE,
  video_url     text,
  loader        text CHECK (loader IN ('barbell', 'smith', 'pin', 'cable', 'dumbbell', 'bodyweight', 'dial')),
  loader_config jsonb,
  notes         text,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, exercise_id)
);

-- The loader's state when the set was logged, e.g. {"plates": [20, 2.5]},
-- {"attachment": "rope"}, {"mode": "assisted", "bodyweight": 58}.
ALTER TABLE sets ADD COLUMN detail jsonb;

-- Plan days get client-made ids (so a plan built offline can be referenced by
-- workouts before it syncs). Swapping two weekdays in one save needs the
-- uniqueness check at commit time.
ALTER TABLE plan_days DROP CONSTRAINT plan_days_plan_id_weekday_key;
ALTER TABLE plan_days ADD CONSTRAINT plan_days_plan_id_weekday_key
  UNIQUE (plan_id, weekday) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE plans ALTER COLUMN name SET DEFAULT 'My week';

-- Starter library (owner_id NULL = shared). Muscle ids match the body map.
INSERT INTO exercises (name, loader, loader_config, primary_muscles, secondary_muscles) VALUES
-- Chest
('Smith flat bench press', 'smith', '{}', '{chest-lower,chest-upper}', '{delt-front,triceps-lateral,triceps-long}'),
('Barbell bench press', 'barbell', '{}', '{chest-lower,chest-upper}', '{delt-front,triceps-lateral,triceps-long}'),
('Incline barbell bench press', 'barbell', '{}', '{chest-upper}', '{delt-front,triceps-lateral}'),
('Smith incline press', 'smith', '{}', '{chest-upper}', '{delt-front,triceps-lateral}'),
('Machine incline press', 'pin', '{}', '{chest-upper}', '{delt-front,triceps-lateral}'),
('Dumbbell bench press', 'dumbbell', '{}', '{chest-lower,chest-upper}', '{delt-front,triceps-lateral}'),
('Incline dumbbell press', 'dumbbell', '{}', '{chest-upper}', '{delt-front,triceps-lateral}'),
('Pec deck', 'pin', '{}', '{chest-lower,chest-upper}', '{delt-front}'),
('Cable fly', 'cable', '{"attachment": "d", "pair": true}', '{chest-lower,chest-upper}', '{delt-front}'),
('Low-to-high cable fly', 'cable', '{"attachment": "d", "pair": true}', '{chest-upper}', '{delt-front}'),
('Push-up', 'bodyweight', '{}', '{chest-lower,chest-upper}', '{delt-front,triceps-lateral,abs-upper}'),
('Dips', 'bodyweight', '{}', '{chest-lower,triceps-long,triceps-lateral}', '{delt-front}'),
-- Shoulders
('Overhead press', 'barbell', '{}', '{delt-front,delt-side}', '{triceps-lateral,traps-upper}'),
('Smith overhead press', 'smith', '{}', '{delt-front,delt-side}', '{triceps-lateral}'),
('Dumbbell shoulder press', 'dumbbell', '{}', '{delt-front,delt-side}', '{triceps-lateral}'),
('Machine shoulder press', 'pin', '{}', '{delt-front,delt-side}', '{triceps-lateral}'),
('Lateral raise', 'dumbbell', '{}', '{delt-side}', '{traps-upper}'),
('Cable lateral raise', 'cable', '{"attachment": "d"}', '{delt-side}', '{traps-upper}'),
('Reverse pec deck', 'pin', '{}', '{delt-rear}', '{rhomboids,traps-mid}'),
('Face pull', 'cable', '{"attachment": "rope"}', '{delt-rear,traps-mid}', '{rotator-cuff,rhomboids}'),
-- Back
('Pull-up', 'bodyweight', '{}', '{lats,teres-major}', '{biceps,rhomboids,traps-lower}'),
('Chin-up', 'bodyweight', '{}', '{lats,biceps}', '{teres-major,brachialis}'),
('Lat pulldown', 'cable', '{"attachment": "bar"}', '{lats,teres-major}', '{biceps,rhomboids}'),
('Close-grip lat pulldown', 'cable', '{"attachment": "v"}', '{lats}', '{biceps,brachialis}'),
('Seated cable row', 'cable', '{"attachment": "v"}', '{lats,rhomboids,traps-mid}', '{biceps,delt-rear}'),
('Barbell row', 'barbell', '{}', '{lats,rhomboids,traps-mid}', '{biceps,erectors,delt-rear}'),
('One-arm dumbbell row', 'dumbbell', '{"single": true}', '{lats,rhomboids}', '{biceps,delt-rear}'),
('Machine row', 'pin', '{}', '{lats,rhomboids,traps-mid}', '{biceps,delt-rear}'),
('Straight-arm pulldown', 'cable', '{"attachment": "bar"}', '{lats}', '{teres-major,triceps-long}'),
('Deadlift', 'barbell', '{}', '{erectors,glute-max,ham-bf,ham-semi}', '{quad-vl,traps-upper,forearm-flexors}'),
('Dumbbell shrug', 'dumbbell', '{}', '{traps-upper}', '{forearm-flexors}'),
('Back extension', 'bodyweight', '{}', '{erectors}', '{glute-max,ham-bf,ham-semi}'),
-- Arms
('Barbell curl', 'barbell', '{"barKg": 10}', '{biceps}', '{brachialis,forearm-flexors}'),
('Dumbbell curl', 'dumbbell', '{}', '{biceps}', '{brachialis}'),
('Incline dumbbell curl', 'dumbbell', '{}', '{biceps}', '{brachialis}'),
('Hammer curl', 'dumbbell', '{}', '{brachialis}', '{biceps,forearm-extensors}'),
('Cable curl', 'cable', '{"attachment": "bar"}', '{biceps}', '{brachialis}'),
('Preacher curl machine', 'pin', '{}', '{biceps}', '{brachialis}'),
('Triceps pushdown', 'cable', '{"attachment": "rope"}', '{triceps-lateral}', '{triceps-long}'),
('Overhead cable triceps extension', 'cable', '{"attachment": "rope"}', '{triceps-long}', '{triceps-lateral}'),
('Skull crusher', 'barbell', '{"barKg": 10}', '{triceps-long,triceps-lateral}', '{}'),
('Wrist curl', 'dumbbell', '{}', '{forearm-flexors}', '{}'),
('Reverse wrist curl', 'dumbbell', '{}', '{forearm-extensors}', '{}'),
-- Legs
('Back squat', 'barbell', '{}', '{quad-rf,quad-vl,quad-vm,glute-max}', '{adductors,erectors}'),
('Smith squat', 'smith', '{}', '{quad-rf,quad-vl,quad-vm,glute-max}', '{adductors}'),
('Romanian deadlift', 'barbell', '{}', '{ham-bf,ham-semi,glute-max}', '{erectors}'),
('Dumbbell Romanian deadlift', 'dumbbell', '{}', '{ham-bf,ham-semi,glute-max}', '{erectors}'),
('Bulgarian split squat', 'dumbbell', '{}', '{quad-rf,quad-vl,quad-vm,glute-max}', '{adductors,glute-med}'),
('Goblet squat', 'dumbbell', '{"single": true}', '{quad-rf,quad-vl,quad-vm,glute-max}', '{adductors,abs-upper}'),
('Walking lunge', 'dumbbell', '{}', '{quad-vl,quad-vm,glute-max}', '{adductors,ham-bf}'),
('Leg extension', 'pin', '{}', '{quad-rf,quad-vl,quad-vm}', '{}'),
('Lying leg curl', 'pin', '{}', '{ham-bf,ham-semi}', '{calf-gastroc}'),
('Seated leg curl', 'pin', '{}', '{ham-bf,ham-semi}', '{}'),
('Hip thrust', 'barbell', '{}', '{glute-max}', '{ham-bf,ham-semi,glute-med}'),
('Hip abduction machine', 'pin', '{}', '{glute-med}', '{}'),
('Hip adduction machine', 'pin', '{}', '{adductors}', '{}'),
('Standing calf raise', 'pin', '{}', '{calf-gastroc}', '{calf-soleus}'),
('Seated calf raise', 'pin', '{}', '{calf-soleus}', '{calf-gastroc}'),
('Tibialis raise', 'dial', '{}', '{tibialis}', '{}'),
-- Core and neck
('Cable crunch', 'cable', '{"attachment": "rope"}', '{abs-upper,abs-lower}', '{obliques}'),
('Hanging leg raise', 'bodyweight', '{}', '{abs-lower,hip-flexors}', '{obliques}'),
('Ab wheel rollout', 'bodyweight', '{}', '{abs-upper,abs-lower}', '{lats}'),
('Pallof press', 'cable', '{"attachment": "d"}', '{obliques}', '{abs-upper}'),
('Neck curl', 'dial', '{}', '{neck-scm}', '{}'),
-- Anything else
('Kettlebell swing', 'dial', '{}', '{glute-max,ham-bf,ham-semi}', '{erectors}'),
('Sled push', 'dial', '{}', '{quad-rf,quad-vl,quad-vm,glute-max}', '{calf-gastroc}');
