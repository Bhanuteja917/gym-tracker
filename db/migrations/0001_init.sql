-- SetStack schema v1.
-- Auth tables follow Better Auth's default model (quoted camelCase), because the
-- TypeScript auth handler owns them. App tables are snake_case and owned by Go.

CREATE TABLE "user" (
  "id"            text PRIMARY KEY,
  "name"          text NOT NULL,
  "email"         text NOT NULL UNIQUE,
  "emailVerified" boolean NOT NULL DEFAULT false,
  "image"         text,
  "createdAt"     timestamptz NOT NULL DEFAULT now(),
  "updatedAt"     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE "session" (
  "id"        text PRIMARY KEY,
  "expiresAt" timestamptz NOT NULL,
  "token"     text NOT NULL UNIQUE,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "ipAddress" text,
  "userAgent" text,
  "userId"    text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE
);
CREATE INDEX session_user_idx ON "session"("userId");

CREATE TABLE "account" (
  "id"                    text PRIMARY KEY,
  "accountId"             text NOT NULL,
  "providerId"            text NOT NULL,
  "userId"                text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "accessToken"           text,
  "refreshToken"          text,
  "idToken"               text,
  "accessTokenExpiresAt"  timestamptz,
  "refreshTokenExpiresAt" timestamptz,
  "scope"                 text,
  "password"              text,
  "createdAt"             timestamptz NOT NULL DEFAULT now(),
  "updatedAt"             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX account_user_idx ON "account"("userId");

CREATE TABLE "verification" (
  "id"         text PRIMARY KEY,
  "identifier" text NOT NULL,
  "value"      text NOT NULL,
  "expiresAt"  timestamptz NOT NULL,
  "createdAt"  timestamptz NOT NULL DEFAULT now(),
  "updatedAt"  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX verification_identifier_idx ON "verification"("identifier");

-- App tables -----------------------------------------------------------------

CREATE TABLE profiles (
  user_id      text PRIMARY KEY REFERENCES "user"("id") ON DELETE CASCADE,
  unit         text NOT NULL DEFAULT 'kg' CHECK (unit IN ('kg', 'lb')),
  week_starts  smallint NOT NULL DEFAULT 1 CHECK (week_starts BETWEEN 0 AND 6),
  timezone     text NOT NULL DEFAULT 'UTC',
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- owner_id NULL = shared library exercise; otherwise the user's own.
CREATE TABLE exercises (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id     text REFERENCES "user"("id") ON DELETE CASCADE,
  name         text NOT NULL,
  equipment    text,
  -- muscle ids from the body map (e.g. 'chest-upper', 'lats')
  primary_muscles   text[] NOT NULL DEFAULT '{}',
  secondary_muscles text[] NOT NULL DEFAULT '{}',
  video_url    text,
  notes        text,
  archived_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX exercises_owner_name_idx ON exercises (coalesce(owner_id, ''), lower(name));

CREATE TABLE plans (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  name        text NOT NULL,
  is_active   boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX plans_one_active_idx ON plans (user_id) WHERE is_active;

-- weekday: 0 = Sunday ... 6 = Saturday. A weekday with no row is a rest day.
CREATE TABLE plan_days (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id   uuid NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  weekday   smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  title     text NOT NULL,
  UNIQUE (plan_id, weekday)
);

CREATE TABLE plan_items (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_day_id   uuid NOT NULL REFERENCES plan_days(id) ON DELETE CASCADE,
  exercise_id   uuid NOT NULL REFERENCES exercises(id),
  position      integer NOT NULL,
  target_sets   smallint NOT NULL DEFAULT 3,
  rep_min       smallint,
  rep_max       smallint,
  target_weight numeric(6,2),
  rest_seconds  integer,
  notes         text
);
CREATE INDEX plan_items_day_idx ON plan_items (plan_day_id, position);

-- Workouts and sets carry client-generated UUIDs so offline replays are idempotent.
CREATE TABLE workouts (
  id           uuid PRIMARY KEY,
  user_id      text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  plan_day_id  uuid REFERENCES plan_days(id) ON DELETE SET NULL,
  title        text,
  day          date NOT NULL,
  started_at   timestamptz NOT NULL,
  ended_at     timestamptz,
  notes        text,
  deleted_at   timestamptz,
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX workouts_user_day_idx ON workouts (user_id, day DESC);

CREATE TABLE sets (
  id           uuid PRIMARY KEY,
  workout_id   uuid NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
  user_id      text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  exercise_id  uuid NOT NULL REFERENCES exercises(id),
  position     integer NOT NULL,
  kind         text NOT NULL DEFAULT 'working' CHECK (kind IN ('warmup', 'working', 'drop', 'failure')),
  weight       numeric(6,2),
  reps         smallint,
  rpe          numeric(3,1),
  done_at      timestamptz,
  deleted_at   timestamptz,
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sets_workout_idx ON sets (workout_id, position);
CREATE INDEX sets_user_exercise_idx ON sets (user_id, exercise_id, done_at DESC);

CREATE TABLE bodyweight_logs (
  user_id  text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  day      date NOT NULL,
  weight   numeric(5,2) NOT NULL,
  PRIMARY KEY (user_id, day)
);

-- metric: 'lift' (exercise_id set), 'bodyweight', 'volume' (muscle set), 'consistency'
CREATE TABLE goals (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  metric       text NOT NULL CHECK (metric IN ('lift', 'bodyweight', 'volume', 'consistency')),
  exercise_id  uuid REFERENCES exercises(id) ON DELETE CASCADE,
  muscle       text,
  start_value  numeric(8,2),
  target_value numeric(8,2) NOT NULL,
  start_day    date NOT NULL,
  target_day   date NOT NULL,
  achieved_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
