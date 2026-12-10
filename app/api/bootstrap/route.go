package route

import (
	"log"
	"net/http"

	"github.com/bhanuteja917/setstack/internal/app"
	"github.com/bhanuteja917/setstack/internal/auth"
	"github.com/bhanuteja917/setstack/internal/db"
	"github.com/bhanuteja917/setstack/internal/httpx"
)

// GET /api/bootstrap returns everything the client caches to work offline:
// profile and gym, exercises, the active plan, recent workouts and sets, and
// bodyweight logs.
func GET(w http.ResponseWriter, r *http.Request) {
	u, ok := auth.Require(w, r)
	if !ok {
		return
	}
	pool, err := db.Pool(r.Context())
	if err != nil {
		httpx.Error(w, http.StatusServiceUnavailable, "database unavailable")
		return
	}
	data, err := app.Bootstrap(r.Context(), pool, app.User{ID: u.ID, Name: u.Name, Email: u.Email})
	if err != nil {
		log.Printf("bootstrap %s: %v", u.ID, err)
		httpx.Error(w, http.StatusInternalServerError, "could not load data")
		return
	}
	httpx.JSON(w, http.StatusOK, data)
}
