package route

import (
	"net/http"
	"runtime"

	"github.com/bhanuteja917/setstack/internal/db"
	"github.com/bhanuteja917/setstack/internal/httpx"
	"github.com/bhanuteja917/setstack/internal/runtimeguard"
)

// GET /api/health reports that the Go process is up and can reach Postgres.
func GET(w http.ResponseWriter, r *http.Request) {
	defer runtimeguard.Track("health")()
	ctx, cancel := db.WithTimeout(r.Context())
	defer cancel()
	pool, err := db.Pool()
	if err != nil {
		httpx.Error(w, http.StatusServiceUnavailable, err.Error())
		return
	}
	var version string
	if err := pool.QueryRow(ctx, "SELECT current_setting('server_version')").Scan(&version); err != nil {
		httpx.Error(w, http.StatusServiceUnavailable, "database unreachable")
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]string{
		"status":   "ok",
		"go":       runtime.Version(),
		"postgres": version,
	})
}
