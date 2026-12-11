// Package runtimeguard makes the shared Go route process leave evidence when
// it stops, and keeps the Go heap inside the container's memory limit.
//
// On Vercel every route.go handler runs in one process. When that process
// exits, every Go route fails at once and the platform only reports
// "Application exited with code N", and the Hobby plan keeps logs for an hour.
// So besides logging to stderr, every event is also handed to a Sink, which
// internal/db points at a Postgres table that outlives the logs:
//
//   - start:  each time a process starts, so restarts show up as rows.
//   - signal: a stop signal from the platform, with uptime and load.
//   - panic:  a handler panic, with its stack (the request fails, the
//     process lives on).
//   - crash:  the Go runtime's own crash report when the process dies of a
//     fatal panic or error. A small monitor process receives it through
//     debug.SetCrashOutput and records it; if the monitor dies with the
//     container, the report is kept in a file and recorded at next start.
package runtimeguard

import (
	"fmt"
	"io"
	"log"
	"os"
	"os/exec"
	"os/signal"
	"runtime"
	"runtime/debug"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"testing"
	"time"
)

// Event is one thing worth keeping after the logs expire.
type Event struct {
	Kind       string // start, signal, panic, crash
	Deployment string
	PID        int
	Uptime     time.Duration
	Detail     string
}

// Sink stores an event. It must return within a few seconds.
type Sink func(Event) error

const monitorEnv = "SETSTACK_CRASH_MONITOR"

var (
	started  = time.Now()
	inFlight atomic.Int64
	sink     Sink
	once     sync.Once
)

// CrashFile is where a crash report waits if it could not be recorded yet.
var CrashFile = os.TempDir() + "/setstack-go-crash.txt"

// Start sets up crash evidence once per process. Call it from an init
// function that every route reaches; s may be nil to log to stderr only.
// In the monitor process it never returns.
func Start(s Sink) {
	once.Do(func() {
		sink = s
		if os.Getenv(monitorEnv) == "1" {
			runMonitor()
			os.Exit(0)
		}
		debug.SetTraceback("all")
		limit := setMemoryLimit()
		logSignals()
		if !testing.Testing() {
			startMonitor()
		}
		log.Printf("setstack go: process started pid=%d go=%s cpus=%d memlimit=%s",
			os.Getpid(), runtime.Version(), runtime.GOMAXPROCS(0), limit)
		go func() {
			defer func() { _ = recover() }()
			if b, err := os.ReadFile(CrashFile); err == nil && len(b) > 0 {
				if record(Event{Kind: "crash", Detail: "found at start, from an earlier process:\n" + string(b)}) == nil {
					_ = os.Remove(CrashFile)
				}
			}
			record(Event{Kind: "start", Detail: fmt.Sprintf("go=%s memlimit=%s", runtime.Version(), limit)})
		}()
	})
}

// Track counts a request as in flight, logs requests that run long, and
// records a handler panic with its stack before letting it continue. Use it
// as `defer runtimeguard.Track("sync")()` at the top of a handler.
func Track(route string) func() {
	inFlight.Add(1)
	begin := time.Now()
	return func() {
		inFlight.Add(-1)
		if p := recover(); p != nil {
			detail := fmt.Sprintf("route=%s panic=%v\n%s", route, p, debug.Stack())
			log.Printf("setstack go: handler panic %s", detail)
			record(Event{Kind: "panic", Detail: detail})
			panic(p)
		}
		if d := time.Since(begin); d > 10*time.Second {
			log.Printf("setstack go: slow request route=%s took=%s", route, d.Round(time.Millisecond))
		}
	}
}

func record(e Event) error {
	if sink == nil {
		return nil
	}
	if e.Deployment == "" {
		e.Deployment = os.Getenv("VERCEL_DEPLOYMENT_ID")
	}
	if e.PID == 0 {
		e.PID = os.Getpid()
	}
	if e.Uptime == 0 {
		e.Uptime = time.Since(started)
	}
	if err := sink(e); err != nil {
		log.Printf("setstack go: could not record %s event: %v", e.Kind, err)
		return err
	}
	return nil
}

// startMonitor re-runs this binary as a monitor and points the runtime's
// crash output at it. Without a monitor, the report still reaches stderr.
func startMonitor() {
	exe, err := os.Executable()
	if err != nil {
		log.Printf("setstack go: no crash monitor: %v", err)
		return
	}
	r, w, err := os.Pipe()
	if err != nil {
		log.Printf("setstack go: no crash monitor: %v", err)
		return
	}
	cmd := exec.Command(exe)
	cmd.Env = append(os.Environ(), monitorEnv+"=1", "SETSTACK_PARENT_PID="+strconv.Itoa(os.Getpid()), "PORT=")
	cmd.Stdin = r
	cmd.Stdout = os.Stderr
	cmd.Stderr = os.Stderr
	if err := cmd.Start(); err != nil {
		r.Close()
		w.Close()
		log.Printf("setstack go: no crash monitor: %v", err)
		return
	}
	r.Close()
	if err := debug.SetCrashOutput(w, debug.CrashOptions{}); err != nil {
		log.Printf("setstack go: no crash monitor: %v", err)
	}
	w.Close() // SetCrashOutput keeps its own copy
	go func() { _ = cmd.Wait() }()
}

// runMonitor waits for the parent to exit. If the parent crashed, its crash
// report arrives on stdin before the pipe closes.
func runMonitor() {
	signal.Ignore(syscall.SIGTERM, syscall.SIGINT, syscall.SIGHUP)
	b, _ := io.ReadAll(os.Stdin)
	if len(b) == 0 {
		return
	}
	_ = os.WriteFile(CrashFile, b, 0o600)
	pid, _ := strconv.Atoi(os.Getenv("SETSTACK_PARENT_PID"))
	if record(Event{Kind: "crash", PID: pid, Detail: string(b)}) == nil {
		_ = os.Remove(CrashFile)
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

// logSignals records any stop signal the platform sends, with how long the
// process ran and what it was doing.
//
// On Vercel the Go server runs as PID 1 in its container, and the platform
// stops an idle container with SIGTERM. PID 1 can't be killed by a signal it
// doesn't handle, so Go's default handling falls back to exit(2), which Vercel
// reports as "Application exited with code 2" even though nothing broke. So a
// stop request is handled here: wait briefly for requests in flight, then exit
// cleanly. SIGQUIT keeps Go's default (stack dump), since it asks for one.
func logSignals() {
	ch := make(chan os.Signal, 4)
	signal.Notify(ch, syscall.SIGTERM, syscall.SIGINT, syscall.SIGHUP, syscall.SIGQUIT)
	go func() {
		for sig := range ch {
			var m runtime.MemStats
			runtime.ReadMemStats(&m)
			detail := fmt.Sprintf("signal=%v in-flight=%d heap=%dMiB goroutines=%d",
				sig, inFlight.Load(), m.HeapAlloc>>20, runtime.NumGoroutine())
			log.Printf("setstack go: received %s after %s", detail, time.Since(started).Round(time.Second))
			done := make(chan struct{})
			go func() { record(Event{Kind: "signal", Detail: detail}); close(done) }()
			select {
			case <-done:
			case <-time.After(3 * time.Second):
			}
			if sig == syscall.SIGQUIT {
				signal.Reset(sig)
				_ = syscall.Kill(os.Getpid(), syscall.SIGQUIT)
				continue
			}
			deadline := time.Now().Add(10 * time.Second)
			for inFlight.Load() > 0 && time.Now().Before(deadline) {
				time.Sleep(50 * time.Millisecond)
			}
			log.Printf("setstack go: stopping cleanly, in-flight=%d", inFlight.Load())
			os.Exit(0)
		}
	}()
}
