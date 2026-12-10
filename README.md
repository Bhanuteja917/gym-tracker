# SetStack

Personal gym tracker: log sets every day, curate a weekly plan, keep a video
link per exercise, and see progress against a pace you choose.

One Next.js 16.5 app in two languages:

- `app/**/page.tsx` — React pages (TypeScript)
- `app/api/**/route.go` — the app API, as experimental Go Route Handlers
- `app/api/auth/[...all]/route.ts` — Better Auth (sign-in), the only TS API route
- `internal/` — shared Go packages (db pool, session check, JSON helpers)
- `db/migrations/` — plain SQL, applied in order by `go run ./cmd/migrate`

## Develop

Needs Node 22+ and Go 1.24+.

```sh
cp .env.example .env   # fill in DATABASE_URL and BETTER_AUTH_SECRET
npm install
go mod download        # Next builds don't fetch Go modules
npm run db:migrate
npm run dev
```

`npm run check` runs the TypeScript typecheck, `go vet` and `go test`.

## Go routes notes

- Go handlers read the real process environment; `next.config` env inlining doesn't reach them.
- `next build` compiles all Go routes into one executable for the build machine's OS/CPU (no cross-compiling).
- Go verifies Better Auth's session cookie itself (`internal/auth`), so both runtimes must share `BETTER_AUTH_SECRET`.
