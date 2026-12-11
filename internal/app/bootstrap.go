package app

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// HistoryDays is how far back Bootstrap sends workouts. The client uses them
// for "last time" hints and the week view; long-range analytics query separately.
const HistoryDays = 120

// Bootstrap loads everything the client caches for offline use.
func Bootstrap(ctx context.Context, pool *pgxpool.Pool, u User) (*BootstrapData, error) {
	if _, err := pool.Exec(ctx, `INSERT INTO profiles (user_id) VALUES ($1) ON CONFLICT DO NOTHING`, u.ID); err != nil {
		return nil, err
	}
	out := &BootstrapData{User: u, ServerTime: time.Now().UTC()}

	err := pool.QueryRow(ctx, `SELECT unit, week_starts, timezone, gym, rest_sets, rest_exercises FROM profiles WHERE user_id = $1`, u.ID).
		Scan(&out.Profile.Unit, &out.Profile.WeekStarts, &out.Profile.Timezone, &out.Profile.Gym, &out.Profile.RestSets, &out.Profile.RestExercises)
	if err != nil {
		return nil, err
	}

	rows, err := pool.Query(ctx, `
		SELECT e.id, e.name, e.owner_id IS NOT NULL,
		       coalesce(p.loader, e.loader), coalesce(p.loader_config, e.loader_config),
		       e.primary_muscles, e.secondary_muscles,
		       coalesce(p.video_url, e.video_url), coalesce(p.notes, e.notes)
		FROM exercises e
		LEFT JOIN exercise_prefs p ON p.exercise_id = e.id AND p.user_id = $1
		WHERE (e.owner_id IS NULL OR e.owner_id = $1) AND e.archived_at IS NULL
		ORDER BY lower(e.name)`, u.ID)
	if err != nil {
		return nil, err
	}
	out.Exercises, err = pgx.CollectRows(rows, func(r pgx.CollectableRow) (Exercise, error) {
		var e Exercise
		err := r.Scan(&e.ID, &e.Name, &e.Own, &e.Loader, &e.LoaderConfig, &e.Primary, &e.Secondary, &e.VideoURL, &e.Notes)
		return e, err
	})
	if err != nil {
		return nil, err
	}

	if out.Plan, err = loadPlan(ctx, pool, u.ID); err != nil {
		return nil, err
	}

	rows, err = pool.Query(ctx, `
		SELECT id, plan_day_id, title, to_char(day, 'YYYY-MM-DD'), started_at, ended_at, notes, deleted_at, updated_at
		FROM workouts
		WHERE user_id = $1 AND deleted_at IS NULL AND day >= current_date - $2::int
		ORDER BY started_at`, u.ID, HistoryDays)
	if err != nil {
		return nil, err
	}
	out.Workouts, err = pgx.CollectRows(rows, func(r pgx.CollectableRow) (Workout, error) {
		var w Workout
		err := r.Scan(&w.ID, &w.PlanDayID, &w.Title, &w.Day, &w.StartedAt, &w.EndedAt, &w.Notes, &w.DeletedAt, &w.UpdatedAt)
		return w, err
	})
	if err != nil {
		return nil, err
	}

	rows, err = pool.Query(ctx, `
		SELECT s.id, s.workout_id, s.exercise_id, s.position, s.kind, s.weight::float8, s.reps,
		       s.rpe::float8, s.done_at, s.deleted_at, s.detail, s.updated_at
		FROM sets s JOIN workouts w ON w.id = s.workout_id
		WHERE s.user_id = $1 AND s.deleted_at IS NULL AND w.deleted_at IS NULL
		  AND w.day >= current_date - $2::int
		ORDER BY s.workout_id, s.position`, u.ID, HistoryDays)
	if err != nil {
		return nil, err
	}
	out.Sets, err = pgx.CollectRows(rows, func(r pgx.CollectableRow) (Set, error) {
		var s Set
		err := r.Scan(&s.ID, &s.WorkoutID, &s.ExerciseID, &s.Position, &s.Kind, &s.Weight, &s.Reps,
			&s.RPE, &s.DoneAt, &s.DeletedAt, &s.Detail, &s.UpdatedAt)
		return s, err
	})
	if err != nil {
		return nil, err
	}

	rows, err = pool.Query(ctx, `
		SELECT to_char(day, 'YYYY-MM-DD'), weight::float8 FROM bodyweight_logs
		WHERE user_id = $1 AND day >= current_date - 365 ORDER BY day`, u.ID)
	if err != nil {
		return nil, err
	}
	out.Bodyweight, err = pgx.CollectRows(rows, func(r pgx.CollectableRow) (Bodyweight, error) {
		var b Bodyweight
		err := r.Scan(&b.Day, &b.Weight)
		return b, err
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

type querier interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
}

func loadPlan(ctx context.Context, q querier, userID string) (Plan, error) {
	plan := Plan{Days: []PlanDay{}}
	rows, err := q.Query(ctx, `
		SELECT d.id, d.weekday, d.title, i.exercise_id, i.target_sets, i.rep_min, i.rep_max,
		       i.target_weight::float8, i.rest_seconds, i.notes
		FROM plans p
		JOIN plan_days d ON d.plan_id = p.id
		LEFT JOIN plan_items i ON i.plan_day_id = d.id
		WHERE p.user_id = $1 AND p.is_active
		ORDER BY d.weekday, i.position`, userID)
	if err != nil {
		return plan, err
	}
	defer rows.Close()
	for rows.Next() {
		var (
			d  PlanDay
			it PlanItem
			ex *string
			ts *int
		)
		if err := rows.Scan(&d.ID, &d.Weekday, &d.Title, &ex, &ts, &it.RepMin, &it.RepMax,
			&it.TargetWeight, &it.RestSeconds, &it.Notes); err != nil {
			return plan, err
		}
		if n := len(plan.Days); n == 0 || plan.Days[n-1].ID != d.ID {
			d.Items = []PlanItem{}
			plan.Days = append(plan.Days, d)
		}
		if ex != nil {
			it.ExerciseID = *ex
			if ts != nil {
				it.TargetSets = *ts
			}
			last := &plan.Days[len(plan.Days)-1]
			last.Items = append(last.Items, it)
		}
	}
	return plan, rows.Err()
}
