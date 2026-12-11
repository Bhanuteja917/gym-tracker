// Package runtimeguard makes the shared Go route process leave evidence when
// it stops, and keeps the Go heap inside the container's memory limit.
//
// On Vercel every route.go handler runs in one process. When that process
// exits, every Go route fails at once and the platform only reports
// "Application exited with code N". This package is imported by internal/db,
// which every route uses, so its init runs once per process.
package runtimeguard

import (
	"log"
	"os"
	"os/signal"
	"runtime"
	"runtime/debug"
	"strconv"
	"strings"
	"sync/atomic"
	"syscall"
	"time"
)

var (
	started  = time.Now()
	inFlight atomic.Int64
)

func init() {
	// Print every goroutine's stack on a fatal panic, not only the one that
	// panicked, so a crash in a background goroutine is visible too.
	debug.SetTraceback("all")
	limit := setMemoryLimit()
	logSignals()
	log.Printf("setstack go: process started pid=%d go=%s cpus=%d memlimit=%s",
		os.Getpid(), runtime.Version(), runtime.GOMAXPROCS(0), limit)
}

// Track counts a request as in flight and logs requests that run long. Use it
// as `defer runtimeguard.Track("sync")()` at the top of a handler.
func Track(route string) func() {
	inFlight.Add(1)
	begin := time.Now()
	return func() {
		inFlight.Add(-1)
		if d := time.Since(begin); d > 10*time.Second {
			log.Printf("setstack go: slow request route=%s took=%s", route, d.Round(time.Millisecond))
		}
	}
}

// setMemoryLimit sets a soft Go memory limit at 80% of the container's cgroup
// limit, so the garbage collector works harder before the heap reaches it.
// GOMEMLIMIT, when set, wins.
func setMemoryLimit() string {
	if os.Getenv("GOMEMLIMIT") != "" {
		return "GOMEMLIMIT=" + os.Getenv("GOMEMLIMIT")
	}
	for _, path := range []string{"/sys/fs/cgroup/memory.max", "/sys/fs/cgroup/memory/memory.limit_in_bytes"} {
		b, err := os.ReadFile(path)
		if err != nil {
			continue
		}
		n, err := strconv.ParseInt(strings.TrimSpace(string(b)), 10, 64)
		if err != nil || n <= 0 || n >= 1<<50 {
			return "none"
		}
		debug.SetMemoryLimit(n / 10 * 8)
		return strconv.FormatInt(n/10*8>>20, 10) + "MiB"
	}
	return "none"
}

// logSignals logs any stop signal the platform sends, with how long the
// process ran and what it was doing, then lets the signal act as it would
// have without this handler.
func logSignals() {
	ch := make(chan os.Signal, 4)
	signal.Notify(ch, syscall.SIGTERM, syscall.SIGINT, syscall.SIGHUP, syscall.SIGQUIT)
	go func() {
		for sig := range ch {
			var m runtime.MemStats
			runtime.ReadMemStats(&m)
			log.Printf("setstack go: received %v after %s, in-flight=%d heap=%dMiB goroutines=%d",
				sig, time.Since(started).Round(time.Second), inFlight.Load(), m.HeapAlloc>>20, runtime.NumGoroutine())
			signal.Reset(sig)
			if s, ok := sig.(syscall.Signal); ok {
				_ = syscall.Kill(os.Getpid(), s)
			}
		}
	}()
}
