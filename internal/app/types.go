// Package app holds the SetStack data API: one read that gives the client
// everything it needs to work offline (Bootstrap), and one write that applies
// a batch of changes the client queued while offline (Sync).
package app

import (
	"encoding/json"
	"time"
)

type Profile struct {
	Unit       string          `json:"unit"`
	WeekStarts int             `json:"weekStarts"`
	Timezone   string          `json:"timezone"`
	Gym        json.RawMessage `json:"gym"`
	// Rest timer defaults in seconds.
	RestSets      int `json:"restSets"`
	RestExercises int `json:"restExercises"`
}

type Exercise struct {
	ID           string          `json:"id"`
	Name         string          `json:"name"`
	Own          bool            `json:"own"`
	Loader       string          `json:"loader"`
	LoaderConfig json.RawMessage `json:"loaderConfig"`
	Primary      []string        `json:"primaryMuscles"`
	Secondary    []string        `json:"secondaryMuscles"`
	VideoURL     *string         `json:"videoUrl"`
	Notes        *string         `json:"notes"`
}

type PlanItem struct {
	ExerciseID   string   `json:"exerciseId"`
	TargetSets   int      `json:"targetSets"`
	RepMin       *int     `json:"repMin"`
	RepMax       *int     `json:"repMax"`
	TargetWeight *float64 `json:"targetWeight"`
	RestSeconds  *int     `json:"restSeconds"`
	Notes        *string  `json:"notes"`
}

type PlanDay struct {
	ID      string     `json:"id"`
	Weekday int        `json:"weekday"`
	Title   string     `json:"title"`
	Items   []PlanItem `json:"items"`
}

type Plan struct {
	Days []PlanDay `json:"days"`
}

type Workout struct {
	ID        string     `json:"id"`
	PlanDayID *string    `json:"planDayId"`
	Title     *string    `json:"title"`
	Day       string     `json:"day"`
	StartedAt time.Time  `json:"startedAt"`
	EndedAt   *time.Time `json:"endedAt"`
	Notes     *string    `json:"notes"`
	DeletedAt *time.Time `json:"deletedAt"`
	UpdatedAt time.Time  `json:"updatedAt"`
}

type Set struct {
	ID         string          `json:"id"`
	WorkoutID  string          `json:"workoutId"`
	ExerciseID string          `json:"exerciseId"`
	Position   int             `json:"position"`
	Kind       string          `json:"kind"`
	Weight     *float64        `json:"weight"`
	Reps       *int            `json:"reps"`
	RPE        *float64        `json:"rpe"`
	DoneAt     *time.Time      `json:"doneAt"`
	DeletedAt  *time.Time      `json:"deletedAt"`
	Detail     json.RawMessage `json:"detail"`
	UpdatedAt  time.Time       `json:"updatedAt"`
}

type Bodyweight struct {
	Day    string  `json:"day"`
	Weight float64 `json:"weight"`
}

type User struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Email string `json:"email"`
}

type BootstrapData struct {
	User       User         `json:"user"`
	Profile    Profile      `json:"profile"`
	Exercises  []Exercise   `json:"exercises"`
	Plan       Plan         `json:"plan"`
	Workouts   []Workout    `json:"workouts"`
	Sets       []Set        `json:"sets"`
	Bodyweight []Bodyweight `json:"bodyweight"`
	ServerTime time.Time    `json:"serverTime"`
}

// ExercisePref is a person's settings for one exercise (any exercise, shared or own).
type ExercisePref struct {
	ExerciseID   string          `json:"exerciseId"`
	VideoURL     *string         `json:"videoUrl"`
	Loader       *string         `json:"loader"`
	LoaderConfig json.RawMessage `json:"loaderConfig"`
	Notes        *string         `json:"notes"`
}

// OwnExercise creates or edits an exercise the person made themselves.
type OwnExercise struct {
	ID           string          `json:"id"`
	Name         string          `json:"name"`
	Loader       string          `json:"loader"`
	LoaderConfig json.RawMessage `json:"loaderConfig"`
	Primary      []string        `json:"primaryMuscles"`
	Secondary    []string        `json:"secondaryMuscles"`
	VideoURL     *string         `json:"videoUrl"`
	Notes        *string         `json:"notes"`
	Archived     bool            `json:"archived"`
}

type ProfileUpdate struct {
	Unit          *string         `json:"unit"`
	Timezone      *string         `json:"timezone"`
	Gym           json.RawMessage `json:"gym"`
	RestSets      *int            `json:"restSets"`
	RestExercises *int            `json:"restExercises"`
}

// SyncRequest is one batch from the client's outbox. Everything in it is
// idempotent: replaying the same batch changes nothing.
type SyncRequest struct {
	Profile    *ProfileUpdate `json:"profile"`
	Exercises  []OwnExercise  `json:"exercises"`
	Prefs      []ExercisePref `json:"prefs"`
	Plan       *Plan          `json:"plan"`
	Workouts   []Workout      `json:"workouts"`
	Sets       []Set          `json:"sets"`
	Bodyweight []Bodyweight   `json:"bodyweight"`
}

type Rejected struct {
	Kind  string `json:"kind"`
	ID    string `json:"id"`
	Error string `json:"error"`
}

type SyncResult struct {
	Applied  int        `json:"applied"`
	Rejected []Rejected `json:"rejected"`
}
