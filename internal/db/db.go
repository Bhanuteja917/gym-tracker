// Package db holds the process-wide Postgres pool shared by every Go route.
// In production all route.go handlers run in one process, so the pool is
// created once, lazily, on first use.
package db

import (
	"context"
	"errors"
	"os"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/bhanuteja917/setstack/internal/runtimeguard"
)

// Every route imports this package, so this sets up crash evidence once per
// process, recorded in the go_crash_log table.
func init() { runtimeguard.Start(recordEvent) }

// RequestTimeout bounds the database work of one request, so a stuck query
// or a slow Neon wake-up can't hold a request open indefinitely.
const RequestTimeout = 15 * time.Second

var (
	mu   sync.Mutex
	pool *pgxpool.Pool
)

// Pool returns the shared connection pool. If building it fails, the next
// call tries again instead of failing for the life of the process.
//
// The pool is built with a background context, not a request's: the pool's
// own goroutines outlive the request that happened to create it.
func Pool() (*pgxpool.Pool, error) {
	mu.Lock()
	defer mu.Unlock()
	if pool != nil {
		return pool, nil
	}
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		return nil, errors.New("DATABASE_URL is not set")
	}
	cfg, err := pgxpool.ParseConfig(url)
	if err != nil {
		return nil, err
	}
	cfg.MaxConns = 5
	cfg.MaxConnIdleTime = 2 * time.Minute
	cfg.MaxConnLifetime = 30 * time.Minute
	cfg.ConnConfig.ConnectTimeout = 10 * time.Second
	p, err := pgxpool.NewWithConfig(context.Background(), cfg)
	if err != nil {
		return nil, err
	}
	pool = p
	return pool, nil
}

// WithTimeout returns ctx bounded by RequestTimeout.
func WithTimeout(ctx context.Context) (context.Context, context.CancelFunc) {
	return context.WithTimeout(ctx, RequestTimeout)
}

const crashTable = `CREATE TABLE IF NOT EXISTS go_crash_log (
	id         bigserial PRIMARY KEY,
	at         timestamptz NOT NULL DEFAULT now(),
	kind       text NOT NULL,
	deployment text,
	pid        int,
	uptime_s   int,
	detail     text
)`

// recordEvent writes one runtimeguard event to go_crash_log on its own short
// connection, so it works even when the shared pool is the thing that broke.
func recordEvent(e runtimeguard.Event) error {
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		return errors.New("DATABASE_URL is not set")
	}
	if len(e.Detail) > 256<<10 {
		e.Detail = e.Detail[:256<<10] + "\n[cut]"
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	conn, err := pgx.Connect(ctx, url)
	if err != nil {
		return err
	}
	defer conn.Close(context.Background())
	if _, err := conn.Exec(ctx, crashTable); err != nil {
		return err
	}
	_, err = conn.Exec(ctx,
		`INSERT INTO go_crash_log (kind, deployment, pid, uptime_s, detail) VALUES ($1, $2, $3, $4, $5)`,
		e.Kind, e.Deployment, e.PID, int(e.Uptime.Seconds()), e.Detail)
	return err
}
