package app

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Limits keep one batch bounded; the client sends smaller batches anyway.
const (
	MaxBatchItems = 2000
	maxText       = 2000
)

var (
	uuidRe   = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)
	dayRe    = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)
	loaders  = map[string]bool{"barbell": true, "smith": true, "pin": true, "cable": true, "dumbbell": true, "bodyweight": true, "dial": true}
	setKinds = map[string]bool{"warmup": true, "working": true, "drop": true, "failure": true}
)

// ErrBadRequest marks a batch that is malformed as a whole.
var ErrBadRequest = errors.New("bad request")

func (r *SyncRequest) size() int {
	n := len(r.Exercises) + len(r.Prefs) + len(r.Workouts) + len(r.Sets) + len(r.Bodyweight)
	if r.Plan != nil {
		for _, d := range r.Plan.Days {
			n += 1 + len(d.Items)
		}
	}
	return n
}

// Sync applies a batch from the client's outbox for one user. Each item is
// applied in its own savepoint, so one bad item is reported in Rejected and
// does not block the rest. Workouts and sets use last-write-wins on updatedAt.
func Sync(ctx context.Context, pool *pgxpool.Pool, userID string, req *SyncRequest) (*SyncResult, error) {
	if req.size() > MaxBatchItems {
		return nil, fmt.Errorf("%w: batch too large", ErrBadRequest)
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	res := &SyncResult{Rejected: []Rejected{}}
	apply := func(kind, id string, fn func(pgx.Tx) error) error {
		sp, err := tx.Begin(ctx)
		if err != nil {
			return err
		}
		if err := fn(sp); err != nil {
			sp.Rollback(ctx)
			if ctx.Err() != nil {
				return ctx.Err()
			}
			res.Rejected = append(res.Rejected, Rejected{Kind: kind, ID: id, Error: err.Error()})
			return nil
		}
		res.Applied++
		return sp.Commit(ctx)
	}

	if _, err := tx.Exec(ctx, `INSERT INTO profiles (user_id) VALUES ($1) ON CONFLICT DO NOTHING`, userID); err != nil {
		return nil, err
	}
	if p := req.Profile; p != nil {
		if err := apply("profile", userID, func(tx pgx.Tx) error { return updateProfile(ctx, tx, userID, p) }); err != nil {
			return nil, err
		}
	}
	for _, e := range req.Exercises {
		if err := apply("exercise", e.ID, func(tx pgx.Tx) error { return upsertOwnExercise(ctx, tx, userID, e) }); err != nil {
			return nil, err
		}
	}
	for _, p := range req.Prefs {
		if err := apply("pref", p.ExerciseID, func(tx pgx.Tx) error { return upsertPref(ctx, tx, userID, p) }); err != nil {
			return nil, err
		}
	}
	if req.Plan != nil {
		if err := apply("plan", "", func(tx pgx.Tx) error { return replacePlan(ctx, tx, userID, req.Plan) }); err != nil {
			return nil, err
		}
	}
	for _, w := range req.Workouts {
		if err := apply("workout", w.ID, func(tx pgx.Tx) error { return upsertWorkout(ctx, tx, userID, w) }); err != nil {
			return nil, err
		}
	}
	for _, s := range req.Sets {
		if err := apply("set", s.ID, func(tx pgx.Tx) error { return upsertSet(ctx, tx, userID, s) }); err != nil {
			return nil, err
		}
	}
	for _, b := range req.Bodyweight {
		if err := apply("bodyweight", b.Day, func(tx pgx.Tx) error { return upsertBodyweight(ctx, tx, userID, b) }); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return res, nil
}

func checkJSONObject(raw json.RawMessage) error {
	if len(raw) == 0 || string(raw) == "null" {
		return nil
	}
	if len(raw) > 4096 {
		return errors.New("config too large")
	}
	var m map[string]any
	if err := json.Unmarshal(raw, &m); err != nil {
		return errors.New("config must be a JSON object")
	}
	return nil
}

func nullJSON(raw json.RawMessage) any {
	if len(raw) == 0 || string(raw) == "null" {
		return nil
	}
	return []byte(raw)
}

func checkText(s *string) error {
	if s != nil && len(*s) > maxText {
		return errors.New("text too long")
	}
	return nil
}

func checkURL(s *string) error {
	if s == nil || *s == "" {
		return nil
	}
	if len(*s) > 500 || !(strings.HasPrefix(*s, "https://") || strings.HasPrefix(*s, "http://")) {
		return errors.New("video link must be an http(s) URL")
	}
	return nil
}

func updateProfile(ctx context.Context, tx pgx.Tx, userID string, p *ProfileUpdate) error {
	if p.Unit != nil && *p.Unit != "kg" && *p.Unit != "lb" {
		return errors.New("unit must be kg or lb")
	}
	if err := checkJSONObject(p.Gym); err != nil {
		return err
	}
	if p.Timezone != nil && len(*p.Timezone) > 64 {
		return errors.New("timezone too long")
	}
	for _, v := range []*int{p.RestSets, p.RestExercises} {
		if v != nil && (*v < 0 || *v > 1800) {
			return errors.New("rest must be 0 to 1800 seconds")
		}
	}
	_, err := tx.Exec(ctx, `
		UPDATE profiles SET unit = coalesce($2, unit), timezone = coalesce($3, timezone),
		       gym = coalesce($4::jsonb, gym), rest_sets = coalesce($5, rest_sets),
		       rest_exercises = coalesce($6, rest_exercises), updated_at = now()
		WHERE user_id = $1`, userID, p.Unit, p.Timezone, nullJSON(p.Gym), p.RestSets, p.RestExercises)
	return err
}

func upsertOwnExercise(ctx context.Context, tx pgx.Tx, userID string, e OwnExercise) error {
	name := strings.TrimSpace(e.Name)
	switch {
	case !uuidRe.MatchString(e.ID):
		return errors.New("invalid id")
	case name == "" || len(name) > 120:
		return errors.New("name must be 1 to 120 characters")
	case !loaders[e.Loader]:
		return errors.New("unknown loader")
	}
	if err := checkJSONObject(e.LoaderConfig); err != nil {
		return err
	}
	if err := checkURL(e.VideoURL); err != nil {
		return err
	}
	if err := checkText(e.Notes); err != nil {
		return err
	}
	if e.Primary == nil {
		e.Primary = []string{}
	}
	if e.Secondary == nil {
		e.Secondary = []string{}
	}
	cfg := nullJSON(e.LoaderConfig)
	if cfg == nil {
		cfg = []byte("{}")
	}
	tag, err := tx.Exec(ctx, `
		INSERT INTO exercises (id, owner_id, name, loader, loader_config, primary_muscles, secondary_muscles,
		                       video_url, notes, archived_at)
		VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, CASE WHEN $10::bool THEN now() END)
		ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, loader = EXCLUDED.loader,
		       loader_config = EXCLUDED.loader_config, primary_muscles = EXCLUDED.primary_muscles,
		       secondary_muscles = EXCLUDED.secondary_muscles, video_url = EXCLUDED.video_url,
		       notes = EXCLUDED.notes, archived_at = EXCLUDED.archived_at, updated_at = now()
		WHERE exercises.owner_id = EXCLUDED.owner_id`,
		e.ID, userID, name, e.Loader, cfg, e.Primary, e.Secondary, e.VideoURL, e.Notes, e.Archived)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return errors.New("not your exercise")
	}
	return nil
}

func upsertPref(ctx context.Context, tx pgx.Tx, userID string, p ExercisePref) error {
	if !uuidRe.MatchString(p.ExerciseID) {
		return errors.New("invalid exercise id")
	}
	if p.Loader != nil && !loaders[*p.Loader] {
		return errors.New("unknown loader")
	}
	if err := checkJSONObject(p.LoaderConfig); err != nil {
		return err
	}
	if err := checkURL(p.VideoURL); err != nil {
		return err
	}
	if err := checkText(p.Notes); err != nil {
		return err
	}
	tag, err := tx.Exec(ctx, `
		INSERT INTO exercise_prefs (user_id, exercise_id, video_url, loader, loader_config, notes)
		SELECT $1, e.id, $3, $4, $5::jsonb, $6 FROM exercises e
		WHERE e.id = $2::uuid AND (e.owner_id IS NULL OR e.owner_id = $1)
		ON CONFLICT (user_id, exercise_id) DO UPDATE SET video_url = EXCLUDED.video_url,
		       loader = EXCLUDED.loader, loader_config = EXCLUDED.loader_config,
		       notes = EXCLUDED.notes, updated_at = now()`,
		userID, p.ExerciseID, p.VideoURL, p.Loader, nullJSON(p.LoaderConfig), p.Notes)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return errors.New("unknown exercise")
	}
	return nil
}

// replacePlan makes the active plan exactly match p. Day ids come from the
// client and stay stable, so workouts keep pointing at their plan day.
func replacePlan(ctx context.Context, tx pgx.Tx, userID string, p *Plan) error {
	seen := map[int]bool{}
	ids := make([]string, 0, len(p.Days))
	for _, d := range p.Days {
		switch {
		case !uuidRe.MatchString(d.ID):
			return errors.New("invalid plan day id")
		case d.Weekday < 0 || d.Weekday > 6 || seen[d.Weekday]:
			return errors.New("each weekday can appear once")
		case strings.TrimSpace(d.Title) == "" || len(d.Title) > 60:
			return errors.New("day title must be 1 to 60 characters")
		case len(d.Items) > 40:
			return errors.New("too many exercises in a day")
		}
		seen[d.Weekday] = true
		ids = append(ids, d.ID)
	}

	var planID string
	err := tx.QueryRow(ctx, `SELECT id FROM plans WHERE user_id = $1 AND is_active`, userID).Scan(&planID)
	if errors.Is(err, pgx.ErrNoRows) {
		err = tx.QueryRow(ctx, `INSERT INTO plans (user_id, is_active) VALUES ($1, true) RETURNING id`, userID).Scan(&planID)
	}
	if err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM plan_days WHERE plan_id = $1 AND id <> ALL($2::uuid[])`, planID, ids); err != nil {
		return err
	}
	for _, d := range p.Days {
		tag, err := tx.Exec(ctx, `
			INSERT INTO plan_days (id, plan_id, weekday, title) VALUES ($1, $2, $3, $4)
			ON CONFLICT (id) DO UPDATE SET weekday = EXCLUDED.weekday, title = EXCLUDED.title
			WHERE plan_days.plan_id = EXCLUDED.plan_id`, d.ID, planID, d.Weekday, strings.TrimSpace(d.Title))
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return errors.New("plan day belongs to another plan")
		}
	}
	if _, err := tx.Exec(ctx, `DELETE FROM plan_items WHERE plan_day_id = ANY($1::uuid[])`, ids); err != nil {
		return err
	}
	for _, d := range p.Days {
		for pos, it := range d.Items {
			if !uuidRe.MatchString(it.ExerciseID) {
				return errors.New("invalid exercise id")
			}
			if it.TargetSets < 1 || it.TargetSets > 20 {
				return errors.New("sets must be 1 to 20")
			}
			if err := checkText(it.Notes); err != nil {
				return err
			}
			// Exercises the person can't see are skipped rather than failing the plan.
			if _, err := tx.Exec(ctx, `
				INSERT INTO plan_items (plan_day_id, exercise_id, position, target_sets, rep_min, rep_max,
				                        target_weight, rest_seconds, notes)
				SELECT $1, e.id, $3, $4, $5, $6, $7, $8, $9 FROM exercises e
				WHERE e.id = $2::uuid AND (e.owner_id IS NULL OR e.owner_id = $10)`,
				d.ID, it.ExerciseID, pos, it.TargetSets, it.RepMin, it.RepMax, it.TargetWeight,
				it.RestSeconds, it.Notes, userID); err != nil {
				return err
			}
		}
	}
	_, err = tx.Exec(ctx, `SET CONSTRAINTS plan_days_plan_id_weekday_key IMMEDIATE`)
	return err
}

func upsertWorkout(ctx context.Context, tx pgx.Tx, userID string, w Workout) error {
	switch {
	case !uuidRe.MatchString(w.ID):
		return errors.New("invalid id")
	case !dayRe.MatchString(w.Day):
		return errors.New("invalid day")
	case w.UpdatedAt.IsZero() || w.StartedAt.IsZero():
		return errors.New("missing timestamps")
	case w.PlanDayID != nil && !uuidRe.MatchString(*w.PlanDayID):
		return errors.New("invalid plan day id")
	}
	if err := checkText(w.Title); err != nil {
		return err
	}
	if err := checkText(w.Notes); err != nil {
		return err
	}
	tag, err := tx.Exec(ctx, `
		INSERT INTO workouts (id, user_id, plan_day_id, title, day, started_at, ended_at, notes, deleted_at, updated_at)
		VALUES ($1, $2,
		        (SELECT d.id FROM plan_days d JOIN plans p ON p.id = d.plan_id WHERE d.id = $3::uuid AND p.user_id = $2),
		        $4, $5::date, $6, $7, $8, $9, $10)
		ON CONFLICT (id) DO UPDATE SET plan_day_id = EXCLUDED.plan_day_id, title = EXCLUDED.title,
		       day = EXCLUDED.day, started_at = EXCLUDED.started_at, ended_at = EXCLUDED.ended_at,
		       notes = EXCLUDED.notes, deleted_at = EXCLUDED.deleted_at, updated_at = EXCLUDED.updated_at
		WHERE workouts.user_id = EXCLUDED.user_id AND workouts.updated_at <= EXCLUDED.updated_at`,
		w.ID, userID, w.PlanDayID, w.Title, w.Day, w.StartedAt, w.EndedAt, w.Notes, w.DeletedAt, w.UpdatedAt)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ownedOrStale(ctx, tx, `SELECT user_id = $2 FROM workouts WHERE id = $1`, w.ID, userID)
	}
	return nil
}

func upsertSet(ctx context.Context, tx pgx.Tx, userID string, s Set) error {
	switch {
	case !uuidRe.MatchString(s.ID) || !uuidRe.MatchString(s.WorkoutID) || !uuidRe.MatchString(s.ExerciseID):
		return errors.New("invalid id")
	case s.UpdatedAt.IsZero():
		return errors.New("missing updatedAt")
	case s.Kind == "":
		s.Kind = "working"
	}
	if !setKinds[s.Kind] {
		return errors.New("unknown set kind")
	}
	if s.Weight != nil && (*s.Weight < -1000 || *s.Weight > 2000) {
		return errors.New("weight out of range")
	}
	if s.Reps != nil && (*s.Reps < 0 || *s.Reps > 1000) {
		return errors.New("reps out of range")
	}
	if s.RPE != nil && (*s.RPE < 0 || *s.RPE > 10) {
		return errors.New("rpe out of range")
	}
	if err := checkJSONObject(s.Detail); err != nil {
		return err
	}
	tag, err := tx.Exec(ctx, `
		INSERT INTO sets (id, workout_id, user_id, exercise_id, position, kind, weight, reps, rpe,
		                  done_at, deleted_at, detail, updated_at)
		SELECT $1::uuid, w.id, $3::text, e.id, $5::int, $6::text, $7::numeric, $8::smallint, $9::numeric,
		       $10::timestamptz, $11::timestamptz, $12::jsonb, $13::timestamptz
		FROM workouts w, exercises e
		WHERE w.id = $2::uuid AND w.user_id = $3 AND e.id = $4::uuid AND (e.owner_id IS NULL OR e.owner_id = $3)
		ON CONFLICT (id) DO UPDATE SET workout_id = EXCLUDED.workout_id, exercise_id = EXCLUDED.exercise_id,
		       position = EXCLUDED.position, kind = EXCLUDED.kind, weight = EXCLUDED.weight, reps = EXCLUDED.reps,
		       rpe = EXCLUDED.rpe, done_at = EXCLUDED.done_at, deleted_at = EXCLUDED.deleted_at,
		       detail = EXCLUDED.detail, updated_at = EXCLUDED.updated_at
		WHERE sets.user_id = EXCLUDED.user_id AND sets.updated_at <= EXCLUDED.updated_at`,
		s.ID, s.WorkoutID, userID, s.ExerciseID, s.Position, s.Kind, s.Weight, s.Reps, s.RPE,
		s.DoneAt, s.DeletedAt, nullJSON(s.Detail), s.UpdatedAt)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		var ok bool
		err := tx.QueryRow(ctx, `
			SELECT EXISTS (SELECT 1 FROM workouts WHERE id = $1 AND user_id = $3)
			   AND EXISTS (SELECT 1 FROM exercises WHERE id = $2 AND (owner_id IS NULL OR owner_id = $3))`,
			s.WorkoutID, s.ExerciseID, userID).Scan(&ok)
		if err != nil {
			return err
		}
		if !ok {
			return errors.New("unknown workout or exercise")
		}
		return ownedOrStale(ctx, tx, `SELECT user_id = $2 FROM sets WHERE id = $1`, s.ID, userID)
	}
	return nil
}

// ownedOrStale explains a no-op upsert: a newer copy already on the server is
// fine (nil); a row owned by someone else is an error.
func ownedOrStale(ctx context.Context, tx pgx.Tx, sql, id, userID string) error {
	var mine bool
	if err := tx.QueryRow(ctx, sql, id, userID).Scan(&mine); err != nil {
		return err
	}
	if !mine {
		return errors.New("id belongs to someone else")
	}
	return nil
}

func upsertBodyweight(ctx context.Context, tx pgx.Tx, userID string, b Bodyweight) error {
	if !dayRe.MatchString(b.Day) {
		return errors.New("invalid day")
	}
	if b.Weight <= 0 {
		_, err := tx.Exec(ctx, `DELETE FROM bodyweight_logs WHERE user_id = $1 AND day = $2::date`, userID, b.Day)
		return err
	}
	if b.Weight > 500 {
		return errors.New("weight out of range")
	}
	_, err := tx.Exec(ctx, `
		INSERT INTO bodyweight_logs (user_id, day, weight) VALUES ($1, $2::date, $3)
		ON CONFLICT (user_id, day) DO UPDATE SET weight = EXCLUDED.weight`, userID, b.Day, b.Weight)
	return err
}
