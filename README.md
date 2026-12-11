# SetStack

Personal gym tracker: log sets every day, curate a weekly plan, keep a video
link per exercise, and see progress against a pace you choose.

One Next.js 16.5 app in two languages:

- `app/**/page.tsx` — React pages (TypeScript)
- `app/api/**/route.go` — the app API, as experimental Go Route Handlers
- `app/api/auth/[...all]/route.ts` — Better Auth (sign-in), the only TS API route
- `internal/` — shared Go packages (db pool, session check, JSON helpers)
- `db/migrations/` — plain SQL, applied in order by `go run ./cmd/migrate`

## How the app works

- **Offline first.** The client keeps everything in IndexedDB (`lib/store.ts`). `GET /api/bootstrap` returns profile, gym, exercises, the active plan, the last 120 days of workouts and sets, and bodyweight. Every change is applied locally and queued; `POST /api/sync` applies the queue in one transaction (each item in its own savepoint, last write wins on `updatedAt`, ids made on the device so replays are no-ops). `public/sw.js` caches the app pages and scripts so it opens with no network.
- **Loaders.** Each exercise has a `loader` (barbell, smith, pin, cable, dumbbell, bodyweight, dial) and a `loader_config`. The diagrams are drawn in code (`components/loaders`), the maths is in `lib/loaders.ts`. A person's own settings for shared exercises (video link, loader overrides) live in `exercise_prefs`; the gym's bars, plates and dumbbells live in `profiles.gym`.
- **What `sets.weight` means** depends on the loader: total for bars, the stack for pin/cable, one dumbbell, added load for bodyweight (negative when assisted). `sets.detail` keeps the loader state (plates, attachment, bodyweight).
- **Muscles**: `lib/muscles.ts` is the catalogue (8 regions, 19 gym groups, 36 muscles; exercises store muscle ids). `components/BodyMap.tsx` draws the front/back map from `lib/bodymap/geometry.json`, traced from the js-rich-body-highlighter illustration (MIT). The map shows on Today, each exercise, Progress, and the `/muscles` explorer.
- **Drops** are rows with `kind = 'drop'` and `detail.dropOf` set to the set they continue. They add to volume but don't count as sets, PRs or e1RM, and deleting a set deletes its drops.

## Develop

Needs Node 22+ and Go 1.24+.

```sh
cp .env.example .env   # fill in DATABASE_URL and BETTER_AUTH_SECRET
npm install
go mod download        # Next builds don't fetch Go modules
npm run db:migrate
npm run dev
```

`npm run check` runs the TypeScript typecheck, `go vet` and `go test`. The data API tests need a migrated database: `TEST_DATABASE_URL=postgres://... go test ./internal/app`.

## Go routes notes

- Go handlers read the real process environment; `next.config` env inlining doesn't reach them.
- `next build` compiles all Go routes into one executable for the build machine's OS/CPU (no cross-compiling).
- Go verifies Better Auth's session cookie itself (`internal/auth`), so both runtimes must share `BETTER_AUTH_SECRET`.

## Deploy

- **Vercel** (project `setstack`): works. Vercel's build image has no Go, so the build command downloads Go 1.24 first; Vercel then packages the Go routes as a container image. Needs `DATABASE_URL` and `BETTER_AUTH_SECRET` set in the project.
- **Docker** (fallback, e.g. an Oracle VM): `docker build -t setstack .` on the VM itself (Go routes compile for the build machine's CPU), then `docker run --env-file .env -p 3000:3000 setstack`.
