package route

import (
	"errors"
	"net/http"

	"github.com/bhanuteja917/setstack/internal/auth"
	"github.com/bhanuteja917/setstack/internal/httpx"
)

// GET /api/me returns the signed-in user, proving Go can read Better Auth sessions.
func GET(w http.ResponseWriter, r *http.Request) {
	u, err := auth.CurrentUser(r.Context(), r)
	if errors.Is(err, auth.ErrNoSession) {
		httpx.Error(w, http.StatusUnauthorized, "not signed in")
		return
	}
	if err != nil {
		httpx.Error(w, http.StatusInternalServerError, "could not load session")
		return
	}
	httpx.JSON(w, http.StatusOK, u)
}
