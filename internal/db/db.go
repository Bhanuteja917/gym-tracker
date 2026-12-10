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

	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	once    sync.Once
	pool    *pgxpool.Pool
	initErr error
)

// Pool returns the shared connection pool.
func Pool(ctx context.Context) (*pgxpool.Pool, error) {
	once.Do(func() {
		url := os.Getenv("DATABASE_URL")
		if url == "" {
			initErr = errors.New("DATABASE_URL is not set")
			return
		}
		cfg, err := pgxpool.ParseConfig(url)
		if err != nil {
			initErr = err
			return
		}
		cfg.MaxConns = 5
		cfg.MaxConnIdleTime = 2 * time.Minute
		pool, initErr = pgxpool.NewWithConfig(ctx, cfg)
	})
	return pool, initErr
}
