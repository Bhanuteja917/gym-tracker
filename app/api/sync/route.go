package route

import (
	"errors"
	"log"
	"net/http"

	"github.com/bhanuteja917/setstack/internal/app"
	"github.com/bhanuteja917/setstack/internal/auth"
	"github.com/bhanuteja917/setstack/internal/db"
	"github.com/bhanuteja917/setstack/internal/httpx"
	"github.com/bhanuteja917/setstack/internal/runtimeguard"
)

// POST /api/sync applies one batch of changes from the client's offline
// outbox. Replaying a batch is safe; items that fail come back in "rejected".
func POST(w http.ResponseWriter, r *http.Request) {
	defer runtimeguard.Track("sync")()
	ctx, cancel := db.WithTimeout(r.Context())
	defer cancel()
	u, ok := auth.Require(w, r.WithContext(ctx))
	if !ok {
		return
	}
	var req app.SyncRequest
	if !httpx.Decode(w, r, &req, 4<<20) {
		return
	}
	pool, err := db.Pool()
	if err != nil {
		httpx.Error(w, http.StatusServiceUnavailable, "database unavailable")
		return
	}
	res, err := app.Sync(ctx, pool, u.ID, &req)
	if errors.Is(err, app.ErrBadRequest) {
		httpx.Error(w, http.StatusBadRequest, err.Error())
		return
	}
	if err != nil {
		log.Printf("sync %s: %v", u.ID, err)
		httpx.Error(w, http.StatusInternalServerError, "could not save changes")
		return
	}
	httpx.JSON(w, http.StatusOK, res)
}
