package app

import (
	"context"
	"crypto/rand"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// These tests need a migrated database: TEST_DATABASE_URL=postgres://... go test ./internal/app
func testPool(t *testing.T) *pgxpool.Pool {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	pool, err := pgxpool.New(context.Background(), url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	return pool
}

func uuid() string {
	b := make([]byte, 16)
	rand.Read(b)
	b[6] = b[6]&0x0f | 0x40
	b[8] = b[8]&0x3f | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:])
}

func newUser(t *testing.T, pool *pgxpool.Pool) User {
	t.Helper()
	u := User{ID: "test-" + uuid(), Name: "Test", Email: uuid() + "@example.com"}
	if _, err := pool.Exec(context.Background(), `INSERT INTO "user" (id, name, email) VALUES ($1, $2, $3)`, u.ID, u.Name, u.Email); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { pool.Exec(context.Background(), `DELETE FROM "user" WHERE id = $1`, u.ID) })
	return u
}

func exerciseID(t *testing.T, data *BootstrapData, name string) string {
	t.Helper()
	for _, e := range data.Exercises {
		if e.Name == name {
			return e.ID
		}
	}
	t.Fatalf("no exercise %q", name)
	return ""
}

func ptr[T any](v T) *T { return &v }

func TestSyncRoundTrip(t *testing.T) {
	ctx := context.Background()
	pool := testPool(t)
	u := newUser(t, pool)

	data, err := Bootstrap(ctx, pool, u)
	if err != nil {
		t.Fatal(err)
	}
	if len(data.Exercises) < 60 || len(data.Plan.Days) != 0 || len(data.Profile.Gym) == 0 {
		t.Fatalf("fresh bootstrap: %d exercises, %d days, gym %s", len(data.Exercises), len(data.Plan.Days), data.Profile.Gym)
	}
	bench := exerciseID(t, data, "Smith flat bench press")
	ohp := exerciseID(t, data, "Overhead press")

	// Plan: Friday push, Monday upper.
	fri, mon := uuid(), uuid()
	plan := &Plan{Days: []PlanDay{
		{ID: fri, Weekday: 5, Title: "Push", Items: []PlanItem{
			{ExerciseID: bench, TargetSets: 4, RepMin: ptr(6), RepMax: ptr(8)},
			{ExerciseID: ohp, TargetSets: 4, RepMin: ptr(8), RepMax: ptr(8)},
		}},
		{ID: mon, Weekday: 1, Title: "Upper", Items: []PlanItem{{ExerciseID: ohp, TargetSets: 3}}},
	}}
	res, err := Sync(ctx, pool, u.ID, &SyncRequest{Plan: plan})
	if err != nil || len(res.Rejected) != 0 {
		t.Fatalf("plan sync: %v %+v", err, res)
	}
	// Swap the two weekdays in one save (needs the deferred unique check).
	plan.Days[0].Weekday, plan.Days[1].Weekday = 1, 5
	if res, err = Sync(ctx, pool, u.ID, &SyncRequest{Plan: plan}); err != nil || len(res.Rejected) != 0 {
		t.Fatalf("plan swap: %v %+v", err, res)
	}

	// A workout with two sets, sent twice (replay must be a no-op).
	now := time.Now().UTC().Truncate(time.Millisecond)
	wid := uuid()
	batch := &SyncRequest{
		Workouts: []Workout{{ID: wid, PlanDayID: &fri, Title: ptr("Push"), Day: now.Format("2006-01-02"), StartedAt: now, UpdatedAt: now}},
		Sets: []Set{
			{ID: uuid(), WorkoutID: wid, ExerciseID: bench, Position: 0, Weight: ptr(60.0), Reps: ptr(8), DoneAt: &now, UpdatedAt: now, Detail: []byte(`{"plates":[20,2.5]}`)},
			{ID: uuid(), WorkoutID: wid, ExerciseID: bench, Position: 1, Weight: ptr(60.0), Reps: ptr(7), DoneAt: &now, UpdatedAt: now},
		},
		Bodyweight: []Bodyweight{{Day: now.Format("2006-01-02"), Weight: 58.2}},
	}
	for i := 0; i < 2; i++ {
		if res, err = Sync(ctx, pool, u.ID, batch); err != nil || len(res.Rejected) != 0 {
			t.Fatalf("workout sync %d: %v %+v", i, err, res)
		}
	}

	// An older edit must not overwrite a newer one.
	stale := batch.Sets[0]
	stale.Reps = ptr(1)
	stale.UpdatedAt = now.Add(-time.Hour)
	if res, err = Sync(ctx, pool, u.ID, &SyncRequest{Sets: []Set{stale}}); err != nil || len(res.Rejected) != 0 {
		t.Fatalf("stale sync: %v %+v", err, res)
	}

	data, err = Bootstrap(ctx, pool, u)
	if err != nil {
		t.Fatal(err)
	}
	if len(data.Plan.Days) != 2 || data.Plan.Days[0].Title != "Push" || data.Plan.Days[0].Weekday != 1 || len(data.Plan.Days[0].Items) != 2 {
		t.Fatalf("plan after swap: %+v", data.Plan)
	}
	if len(data.Workouts) != 1 || len(data.Sets) != 2 || *data.Sets[0].Reps != 8 || string(data.Sets[0].Detail) == "" {
		t.Fatalf("workouts %d sets %d", len(data.Workouts), len(data.Sets))
	}
	if len(data.Bodyweight) != 1 || data.Bodyweight[0].Weight != 58.2 {
		t.Fatalf("bodyweight %+v", data.Bodyweight)
	}

	// Another person can't touch these rows or attach sets to this workout.
	other := newUser(t, pool)
	steal := batch.Sets[0]
	steal.Reps = ptr(99)
	steal.UpdatedAt = now.Add(time.Hour)
	intrude := Set{ID: uuid(), WorkoutID: wid, ExerciseID: bench, Weight: ptr(1.0), Reps: ptr(1), UpdatedAt: now}
	res, err = Sync(ctx, pool, other.ID, &SyncRequest{
		Sets:     []Set{steal, intrude},
		Workouts: []Workout{{ID: wid, Day: "2020-01-01", StartedAt: now, UpdatedAt: now.Add(time.Hour)}},
		Plan:     &Plan{Days: []PlanDay{{ID: fri, Weekday: 2, Title: "Mine"}}},
	})
	if err != nil {
		t.Fatal(err)
	}
	if res.Applied != 0 || len(res.Rejected) != 4 {
		t.Fatalf("intruder: %+v", res)
	}
	data, _ = Bootstrap(ctx, pool, u)
	if *data.Sets[0].Reps != 8 || len(data.Sets) != 2 || data.Workouts[0].Day == "2020-01-01" || len(data.Plan.Days) != 2 {
		t.Fatal("intruder changed data")
	}
}

func TestPrefsAndOwnExercises(t *testing.T) {
	ctx := context.Background()
	pool := testPool(t)
	u := newUser(t, pool)
	data, _ := Bootstrap(ctx, pool, u)
	fly := exerciseID(t, data, "Cable fly")

	mine := uuid()
	res, err := Sync(ctx, pool, u.ID, &SyncRequest{
		Prefs: []ExercisePref{{ExerciseID: fly, VideoURL: ptr("https://youtu.be/abc"), LoaderConfig: []byte(`{"attachment":"rope"}`)}},
		Exercises: []OwnExercise{
			{ID: mine, Name: "Landmine press", Loader: "barbell", Primary: []string{"chest-upper"}},
			{ID: uuid(), Name: "Bad", Loader: "rocket"},
		},
		Profile: &ProfileUpdate{Gym: []byte(`{"barKg":20,"smithBarKg":10}`)},
	})
	if err != nil {
		t.Fatal(err)
	}
	if res.Applied != 3 || len(res.Rejected) != 1 || res.Rejected[0].Kind != "exercise" {
		t.Fatalf("result %+v", res)
	}
	data, _ = Bootstrap(ctx, pool, u)
	for _, e := range data.Exercises {
		if e.ID == fly && (e.VideoURL == nil || string(e.LoaderConfig) != `{"attachment": "rope"}`) {
			t.Fatalf("pref not applied: %+v %s", e, e.LoaderConfig)
		}
	}
	exerciseID(t, data, "Landmine press")
	if string(data.Profile.Gym) != `{"barKg": 20, "smithBarKg": 10}` {
		t.Fatalf("gym %s", data.Profile.Gym)
	}

	other := newUser(t, pool)
	od, _ := Bootstrap(ctx, pool, other)
	for _, e := range od.Exercises {
		if e.ID == mine {
			t.Fatal("other user sees my exercise")
		}
		if e.ID == fly && e.VideoURL != nil {
			t.Fatal("other user sees my video link")
		}
	}
}
