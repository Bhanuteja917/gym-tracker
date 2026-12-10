// Package auth verifies Better Auth session cookies from Go.
//
// Better Auth (running in app/api/auth/[...all]/route.ts) sets a cookie whose
// value is url-encoded "<token>.<base64 HMAC-SHA256(secret, token)>". We check
// the signature with the shared BETTER_AUTH_SECRET, then look the token up in
// the "session" table.
package auth

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/bhanuteja917/setstack/internal/db"
	"github.com/bhanuteja917/setstack/internal/httpx"
)

// Cookie names Better Auth uses; the __Secure- form is used over HTTPS.
var cookieNames = []string{"__Secure-better-auth.session_token", "better-auth.session_token"}

var ErrNoSession = errors.New("no valid session")

type User struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Email string `json:"email"`
}

// VerifyCookieValue returns the session token if value carries a valid signature.
func VerifyCookieValue(value, secret string) (string, bool) {
	decoded, err := url.QueryUnescape(value)
	if err != nil {
		return "", false
	}
	i := strings.LastIndexByte(decoded, '.')
	if i <= 0 || secret == "" {
		return "", false
	}
	token, sig := decoded[:i], decoded[i+1:]
	got, err := base64.StdEncoding.DecodeString(sig)
	if err != nil {
		return "", false
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(token))
	if !hmac.Equal(got, mac.Sum(nil)) {
		return "", false
	}
	return token, true
}

// CurrentUser returns the signed-in user for the request.
func CurrentUser(ctx context.Context, r *http.Request) (*User, error) {
	secret := os.Getenv("BETTER_AUTH_SECRET")
	var token string
	for _, name := range cookieNames {
		if c, err := r.Cookie(name); err == nil {
			if t, ok := VerifyCookieValue(c.Value, secret); ok {
				token = t
				break
			}
		}
	}
	if token == "" {
		return nil, ErrNoSession
	}
	pool, err := db.Pool(ctx)
	if err != nil {
		return nil, err
	}
	var u User
	err = pool.QueryRow(ctx, `
		SELECT u."id", u."name", u."email"
		FROM "session" s JOIN "user" u ON u."id" = s."userId"
		WHERE s."token" = $1 AND s."expiresAt" > $2`, token, time.Now()).Scan(&u.ID, &u.Name, &u.Email)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNoSession
	}
	if err != nil {
		return nil, err
	}
	return &u, nil
}

// Require returns the signed-in user, or writes a 401/500 JSON error and
// returns false.
func Require(w http.ResponseWriter, r *http.Request) (*User, bool) {
	u, err := CurrentUser(r.Context(), r)
	if errors.Is(err, ErrNoSession) {
		httpx.Error(w, http.StatusUnauthorized, "not signed in")
		return nil, false
	}
	if err != nil {
		httpx.Error(w, http.StatusInternalServerError, "could not load session")
		return nil, false
	}
	return u, true
}
