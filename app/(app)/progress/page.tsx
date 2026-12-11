"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Gate } from "@/components/Shell";
import { dayLabel, localDay, shortDay, weekStart } from "@/lib/day";
import { useRouter } from "next/navigation";
import { BodyMap } from "@/components/BodyMap";
import { countsAsSet, exerciseMap, setsFor, setsPerMuscle, workoutVolume } from "@/lib/derive";
import { GROUP, musclesIn, REGIONS } from "@/lib/muscles";
import { e1rm, fmt, thousands } from "@/lib/loaders";
import { useAppState } from "@/lib/store";
import type { Data } from "@/lib/types";

export default function ProgressPage() {
  return (
    <Gate>
      <Progress />
    </Gate>
  );
}

const WEEK_FULL = 10; // sets a week that colors a muscle fully

function Progress() {
  const d = useAppState().data!;
  const today = localDay();
  const from = weekStart(today, d.profile.weekStarts ?? 1);
  const sessions = d.workouts.filter((w) => w.day >= from && w.endedAt).length;
  const planned = d.plan.days.length;
  const lifts = useMemo(() => topLifts(d), [d]);
  const bw = d.bodyweight.slice(-10);

  return (
    <div className="flex flex-1 flex-col gap-4 px-[18px] pb-4 pt-6">
      <div className="flex flex-col gap-1">
        <span className="eyebrow text-volt">Progress · this week</span>
        <h1 className="display text-[34px]">
          {sessions} of {planned || "?"} sessions
        </h1>
        <span className="text-sm text-mute">Pace goals for lifts, bodyweight and volume come next. Here&apos;s what your logs show so far.</span>
      </div>

      <History d={d} />

      <MusclesThisWeek d={d} from={from} today={today} />

      <section className="flex flex-col gap-2">
        <span className="eyebrow text-mute">Strength, best estimated 1-rep max</span>
        {lifts.length === 0 && <span className="text-sm text-mute">Log a few workouts and your lifts show up here.</span>}
        {lifts.map((l) => (
          <Link key={l.id} href={`/exercise?id=${l.id}`} className="flex items-center justify-between rounded-2xl bg-card px-4 py-3">
            <span className="min-w-0 truncate font-bold">{l.name}</span>
            <span className="flex shrink-0 items-baseline gap-2">
              <span className="tnum text-lg font-extrabold">{fmt(Math.round(l.now))} kg</span>
              {l.change !== 0 && (
                <span className={`tnum text-xs font-bold ${l.change > 0 ? "text-good" : "text-warn"}`}>
                  {l.change > 0 ? "+" : "−"}
                  {fmt(Math.abs(Math.round(l.change * 10) / 10))}
                </span>
              )}
            </span>
          </Link>
        ))}
      </section>

      <section className="flex flex-col gap-2 rounded-2xl bg-card p-4">
        <div className="flex items-baseline justify-between">
          <span className="eyebrow text-mute">Bodyweight</span>
          <Link href="/me" className="text-[13px] text-mute underline">
            Log weight
          </Link>
        </div>
        {bw.length === 0 ? (
          <span className="text-sm text-mute">No weigh-ins yet.</span>
        ) : (
          <>
            <span className="tnum text-2xl font-extrabold">{fmt(bw[bw.length - 1].weight)} kg</span>
            <span className="text-xs text-mute">
              {bw.length > 1 ? `${bw[bw.length - 1].weight >= bw[0].weight ? "+" : "−"}${fmt(Math.abs(Math.round((bw[bw.length - 1].weight - bw[0].weight) * 10) / 10))} kg since ${shortDay(bw[0].day)}` : `on ${shortDay(bw[0].day)}`}
            </span>
          </>
        )}
      </section>

      <span className="text-center text-xs text-dim">{thousands(d.sets.filter(countsAsSet).length)} sets in the last 120 days</span>
    </div>
  );
}

/** Finished workouts, newest first. Each opens its summary, where it can be edited or deleted. */
function History({ d }: { d: Data }) {
  const [all, setAll] = useState(false);
  const list = d.workouts.filter((w) => w.endedAt).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  if (!list.length) return null;
  const shown = all ? list : list.slice(0, 5);
  return (
    <section className="flex flex-col gap-2">
      <span className="eyebrow text-mute">Workouts</span>
      {shown.map((w) => {
        const sets = d.sets.filter((s) => s.workoutId === w.id && countsAsSet(s)).length;
        return (
          <Link key={w.id} href={`/workout/summary?id=${w.id}`} className="flex items-center justify-between gap-3 rounded-2xl bg-card px-4 py-3">
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-bold">{w.title ?? "Workout"}</span>
              <span className="text-xs text-mute">{dayLabel(w.day)}</span>
            </span>
            <span className="tnum shrink-0 text-right text-[13px] text-mute">
              {sets} sets · {thousands(workoutVolume(d, w.id))} kg
            </span>
          </Link>
        );
      })}
      {list.length > 5 && (
        <button onClick={() => setAll((x) => !x)} className="h-10 text-sm font-semibold text-mute underline">
          {all ? "Show fewer" : `Show all ${list.length}`}
        </button>
      )}
    </section>
  );
}

/** This week's sets on the body, then per region with its gym groups. */
function MusclesThisWeek({ d, from, today }: { d: Data; from: string; today: string }) {
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(null);
  const week = useMemo(() => setsPerMuscle(d, from, today), [d, from, today]);
  const heat = Object.fromEntries(Object.entries(week).map(([m, n]) => [m, Math.min(1, n / WEEK_FULL)]));
  const rows = REGIONS.map((r) => ({ r, n: setsFor(d, from, today, musclesIn(r.id, "region")) }));
  const max = Math.max(1, ...rows.map((x) => x.n));
  return (
    <section className="flex flex-col gap-3 rounded-2xl bg-card p-4">
      <div className="flex items-baseline justify-between">
        <span className="eyebrow text-mute">Muscles this week</span>
        <Link href="/muscles" className="text-[13px] text-mute underline">
          Muscle map
        </Link>
      </div>
      <div className="mx-auto w-full max-w-[300px]">
        <BodyMap heat={heat} onPick={(ref) => router.push(`/muscles?m=${ref.id}`)} />
      </div>
      <span className="-mt-1 text-center text-xs text-dim">Brighter means more sets · full at {WEEK_FULL} · tap a muscle</span>
      <div className="flex flex-col">
        {rows.map(({ r, n }) => (
          <div key={r.id} className="flex flex-col">
            <button onClick={() => setOpen((o) => (o === r.id ? null : r.id))} aria-expanded={open === r.id} className="flex h-10 items-center gap-2 text-left text-[13px]">
              <span className="w-[74px] shrink-0 font-semibold">{r.name}</span>
              <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-bg">
                <span className="block h-full rounded-full bg-volt" style={{ width: `${(n / max) * 100}%` }} />
              </span>
              <span className="tnum w-14 shrink-0 text-right text-mute">{fmt(n)} sets</span>
              <span className={`shrink-0 text-dim transition-transform ${open === r.id ? "rotate-90" : ""}`}>›</span>
            </button>
            {open === r.id && (
              <div className="mb-2 flex flex-col gap-1 rounded-xl bg-bg p-2.5">
                {r.groups.map((gid) => (
                  <Link key={gid} href={`/muscles?g=${gid}`} className="flex items-center justify-between text-[13px]">
                    <span>{GROUP[gid].name}</span>
                    <span className="tnum text-mute">{fmt(setsFor(d, from, today, GROUP[gid].muscles))} sets</span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
      <span className="text-xs text-dim">A set counts fully for its main muscles and half for helpers.</span>
    </section>
  );
}

function topLifts(d: Data) {
  const ex = exerciseMap(d);
  const start = new Map(d.workouts.map((w) => [w.id, w.startedAt]));
  const by = new Map<string, { t: string; v: number }[]>();
  for (const s of d.sets) {
    const e = ex.get(s.exerciseId);
    if (!e || s.weight == null || !s.reps || !countsAsSet(s) || e.loader === "bodyweight") continue;
    const list = by.get(e.id) ?? [];
    list.push({ t: start.get(s.workoutId) ?? "", v: e1rm(s.weight, s.reps) });
    by.set(e.id, list);
  }
  return [...by.entries()]
    .map(([id, pts]) => {
      pts.sort((a, b) => a.t.localeCompare(b.t));
      const best = Math.max(...pts.map((p) => p.v));
      const first = pts[0].v;
      return { id, name: ex.get(id)!.name, now: best, change: best - first, n: pts.length };
    })
    .sort((a, b) => b.n - a.n)
    .slice(0, 8);
}
