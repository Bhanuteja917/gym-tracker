"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Glyph, Icon, ICON } from "@/components/Glyph";
import { Gate } from "@/components/Shell";
import { CloseButton, Sheet } from "@/components/ui";
import { localDay, parseDay, prettyDay, WEEKDAYS } from "@/lib/day";
import { BodyMap } from "@/components/BodyMap";
import { exerciseMap, heatOf, lastTime, latestBodyweight, previousSameDay, todaysPlanDay, workoutVolume } from "@/lib/derive";
import { groupsOf } from "@/lib/muscles";
import { fmt, thousands, weightText } from "@/lib/loaders";
import { logBodyweight, setSwap, startWorkout, useAppState } from "@/lib/store";
import type { Data, PlanDay, PlanItem } from "@/lib/types";

const dayTitle = (t: string) => (/day$/i.test(t) ? t : `${t} day`);

function repText(it: PlanItem) {
  if (it.repMin && it.repMax && it.repMin !== it.repMax) return `${it.repMin}–${it.repMax}`;
  return String(it.repMax ?? it.repMin ?? 8);
}

export default function TodayPage() {
  return (
    <Gate>
      <Today />
    </Gate>
  );
}

function Today() {
  const s = useAppState();
  const d = s.data!;
  const router = useRouter();
  const today = localDay();
  const planDay = todaysPlanDay(s, today);
  const realDay = d.plan.days.find((x) => x.weekday === parseDay(today).getDay()) ?? null;
  const swapped = !!planDay && planDay.id !== realDay?.id;
  const [swapOpen, setSwapOpen] = useState(false);
  const active = s.activeWorkoutId ? d.workouts.find((w) => w.id === s.activeWorkoutId) : null;
  const doneToday = d.workouts.filter((w) => w.day === today && w.endedAt);

  const start = (pd: PlanDay | null) => {
    startWorkout({ planDayId: pd?.id ?? null, title: pd?.title ?? "Workout" });
    router.push("/workout");
  };

  return (
    <div className="flex flex-1 flex-col gap-4 px-[18px] pb-4 pt-6">
      {active && (
        <Link href="/workout" className="flex items-center justify-between rounded-2xl bg-volt px-4 py-3 font-extrabold text-bg">
          <span>{active.title ?? "Workout"} in progress</span>
          <span className="flex items-center gap-1">
            Resume <Icon d={ICON.chevron} size={18} />
          </span>
        </Link>
      )}

      {doneToday.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="eyebrow text-mute">Done today</span>
          {doneToday.map((w) => (
            <Link key={w.id} href={`/workout/summary?id=${w.id}`} className="flex items-center justify-between rounded-2xl bg-card px-4 py-3">
              <span className="font-bold">{w.title ?? "Workout"}</span>
              <span className="tnum text-sm text-mute">{thousands(workoutVolume(d, w.id))} kg moved</span>
            </Link>
          ))}
        </div>
      )}

      {d.plan.days.length === 0 ? (
        <NoPlan onEmpty={() => start(null)} />
      ) : planDay ? (
        <PlanToday d={d} day={planDay} swapped={swapped} onSwap={() => setSwapOpen(true)} onStart={() => start(planDay)} hasActive={!!active} />
      ) : (
        <RestDay d={d} onEmpty={() => start(null)} onBorrow={(pd) => setSwap(pd.id)} />
      )}

      {swapOpen && (
        <Sheet title="Swap today's plan" onClose={() => setSwapOpen(false)}>
          <div className="flex flex-col gap-3 px-[18px] pt-6">
            <div className="flex items-center justify-between">
              <h1 className="display text-[28px]">Swap today</h1>
              <CloseButton onClick={() => setSwapOpen(false)} />
            </div>
            <p className="text-sm text-mute">Borrow another day&apos;s plan for today only. Your week stays as it is.</p>
            {d.plan.days.map((pd) => (
              <button
                key={pd.id}
                onClick={() => {
                  setSwap(pd.id === realDay?.id ? null : pd.id);
                  setSwapOpen(false);
                }}
                className={`flex items-center justify-between rounded-2xl px-4 py-3.5 text-left ${pd.id === planDay?.id ? "bg-volt text-bg" : "bg-card"}`}
              >
                <span className="font-bold">{pd.title}</span>
                <span className={`text-sm ${pd.id === planDay?.id ? "text-bg" : "text-mute"}`}>
                  {WEEKDAYS[pd.weekday]}
                  {pd.id === realDay?.id ? " · today's plan" : ""}
                </span>
              </button>
            ))}
            {realDay && (
              <button
                onClick={() => {
                  setSwap(null);
                  setSwapOpen(false);
                }}
                className="text-sm text-mute underline"
              >
                Back to {realDay.title}
              </button>
            )}
          </div>
        </Sheet>
      )}
    </div>
  );
}

function PlanToday({ d, day, swapped, onSwap, onStart, hasActive }: { d: Data; day: PlanDay; swapped: boolean; onSwap: () => void; onStart: () => void; hasActive: boolean }) {
  const ex = exerciseMap(d);
  const items = day.items.filter((it) => ex.has(it.exerciseId));
  const prev = previousSameDay(d, { id: "", planDayId: day.id, title: day.title });
  const prevVol = prev ? workoutVolume(d, prev.id) : 0;
  const totalSets = items.reduce((t, it) => t + it.targetSets, 0);
  const hits = useMemo(() => {
    const list = items.map((it) => ex.get(it.exerciseId)!);
    const main = groupsOf(list.flatMap((e) => e.primaryMuscles));
    const helps = groupsOf(list.flatMap((e) => e.secondaryMuscles)).filter((g) => !main.includes(g));
    return { heat: heatOf(list), main, helps };
  }, [items, ex]);

  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <span className="eyebrow text-volt">{prettyDay(localDay())}{swapped ? " · SWAPPED" : ""}</span>
          <h1 className="display text-[34px]">{dayTitle(day.title)}</h1>
          <span className="text-sm text-mute">
            About {Math.max(10, Math.round((totalSets * 2.5) / 5) * 5)} min
            {prev ? ` · last ${day.title} ${thousands(prevVol)} kg` : ""}
          </span>
        </div>
        <button onClick={onSwap} className="h-11 shrink-0 rounded-xl bg-card px-3.5 text-[13px] font-bold">
          Swap day
        </button>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="eyebrow text-mute">Today&apos;s route · {items.length} stations</span>
        {items.length === 0 ? (
          <Link href="/plan" className="rounded-2xl border-2 border-dashed border-line p-4 text-center text-sm font-bold text-mute">
            No exercises yet. Add some in Plan.
          </Link>
        ) : (
          <div className="relative flex flex-col">
            <div className="absolute bottom-7 left-5 top-7 w-1 rounded-sm bg-[#2E2E34]" />
            {items.map((it, i) => {
              const e = ex.get(it.exerciseId)!;
              const last = lastTime(d, e.id);
              const w = last ? last.sets[0].weight : it.targetWeight;
              return (
                <Link key={`${e.id}-${i}`} href={`/exercise?id=${e.id}`} className="relative flex items-center gap-3.5 py-2">
                  <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] ${i === 0 ? "bg-volt text-bg" : "bg-card"}`}>
                    <Glyph kind={e.loader} />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-base font-bold">{e.name}</span>
                    <span className="text-[13px] text-mute">
                      {it.targetSets} × {repText(it)}
                      {w != null ? ` · ${weightText(e, w)}` : ""}
                    </span>
                  </span>
                  <span className="text-dim">
                    <Icon d={ICON.chevron} size={18} />
                  </span>
                </Link>
              );
            })}
          </div>
        )}
      </div>

      {hits.main.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="eyebrow text-mute">Hits today</span>
          <div className="flex items-center gap-3">
            <Link href="/muscles" aria-label="Open the muscle map" className="w-[132px] shrink-0">
              <BodyMap heat={hits.heat} captions={false} />
            </Link>
            <div className="flex flex-wrap gap-1.5">
              {hits.main.map((g) => (
                <Link key={g.id} href={`/muscles?g=${g.id}`} className="flex h-[30px] items-center rounded-full bg-volt px-3 text-[13px] font-bold text-bg">
                  {g.name}
                </Link>
              ))}
              {hits.helps.slice(0, 4).map((g) => (
                <Link key={g.id} href={`/muscles?g=${g.id}`} className="flex h-[30px] items-center rounded-full bg-card px-3 text-[13px] font-bold">
                  {g.name}
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="flex-1" />
      {!hasActive && (
        <>
          <button onClick={onStart} disabled={items.length === 0} className="h-[58px] shrink-0 rounded-2xl bg-volt text-lg font-extrabold text-bg disabled:opacity-40">
            Start {dayTitle(day.title)}
          </button>
          <EmptyStart />
        </>
      )}
    </>
  );
}

function EmptyStart() {
  const router = useRouter();
  return (
    <button
      onClick={() => {
        startWorkout({ planDayId: null, title: "Workout" });
        router.push("/workout");
      }}
      className="h-9 self-center text-sm text-mute underline"
    >
      or start an empty workout
    </button>
  );
}

function RackedBar({ sign }: { sign: string }) {
  return (
    <div className="relative mx-auto h-[220px] w-full max-w-[354px]" aria-hidden="true">
      <div className="absolute bottom-0 left-[60px] top-0 w-2.5 rounded-sm bg-[#34343A]" />
      <div className="absolute bottom-0 right-[60px] top-0 w-2.5 rounded-sm bg-[#34343A]" />
      <div className="absolute left-[52px] top-[86px] h-3 w-[26px] rounded-sm bg-[#4A4A52]" />
      <div className="absolute right-[52px] top-[86px] h-3 w-[26px] rounded-sm bg-[#4A4A52]" />
      <div className="absolute left-0 right-0 top-[64px] flex items-center justify-center">
        <div className="h-3 w-4 rounded-l bg-steel" />
        <div className="h-[110px] w-[18px] rounded border border-[#0E0E10] bg-[#1E5BD8]" />
        <div className="h-[86px] w-3.5 rounded border border-[#0E0E10] bg-[#2E9E5B]" />
        <div className="h-2 w-[160px]" style={{ background: "repeating-linear-gradient(90deg, #8D9097 0 3px, #7A7D84 3px 6px)" }} />
        <div className="h-[86px] w-3.5 rounded border border-[#0E0E10] bg-[#2E9E5B]" />
        <div className="h-[110px] w-[18px] rounded border border-[#0E0E10] bg-[#1E5BD8]" />
        <div className="h-3 w-4 rounded-r bg-steel" />
      </div>
      <div className="absolute left-1/2 top-[52px] -translate-x-1/2 -rotate-6 rounded-md bg-ink px-3 py-1.5 text-[13px] font-black tracking-wide text-bg shadow-lg">{sign}</div>
    </div>
  );
}

function RestDay({ d, onEmpty, onBorrow }: { d: Data; onEmpty: () => void; onBorrow: (pd: PlanDay) => void }) {
  const today = localDay();
  const wd = parseDay(today).getDay();
  const next = [1, 2, 3, 4, 5, 6, 7].map((i) => (wd + i) % 7).find((x) => d.plan.days.some((p) => p.weekday === x));
  const bw = d.bodyweight.find((b) => b.day === today);
  const [weighing, setWeighing] = useState(false);
  const latest = latestBodyweight(d);

  return (
    <>
      <div className="flex flex-col gap-1">
        <span className="eyebrow text-volt">{prettyDay(today)}</span>
        <h1 className="display text-[34px]">Rest day</h1>
        <span className="text-sm text-mute">Nothing planned. Muscles grow on days like this.</span>
      </div>
      <RackedBar sign={next != null ? `BACK ${WEEKDAYS[next].toUpperCase()}` : "RACKED"} />
      <div className="flex flex-col gap-3 rounded-2xl bg-card p-4">
        <span className="font-bold">Restless anyway?</span>
        <button onClick={onEmpty} className="h-12 rounded-xl bg-volt font-extrabold text-bg">
          Start an empty workout
        </button>
        <span className="text-[13px] text-mute">Or borrow another day&apos;s plan</span>
        <div className="flex flex-wrap gap-1.5">
          {d.plan.days.map((pd) => (
            <button key={pd.id} onClick={() => onBorrow(pd)} className="h-9 rounded-lg bg-bg px-3 text-[13px] font-bold">
              {WEEKDAYS[pd.weekday].slice(0, 3)} · {pd.title}
            </button>
          ))}
        </div>
      </div>
      {weighing ? (
        <form
          className="flex items-center gap-2 rounded-2xl border border-line p-2 pl-4"
          onSubmit={(e) => {
            e.preventDefault();
            const v = parseFloat(String(new FormData(e.currentTarget).get("kg")).replace(",", "."));
            if (Number.isFinite(v) && v > 20 && v < 400) logBodyweight(today, Math.round(v * 10) / 10);
            setWeighing(false);
          }}
        >
          <label className="flex flex-1 items-center gap-2 text-sm text-mute">
            Today
            <input name="kg" autoFocus inputMode="decimal" defaultValue={bw?.weight ?? latest ?? ""} className="w-20 rounded-lg bg-card px-2 py-2 text-base font-bold text-ink outline-none focus:ring-2 focus:ring-volt" aria-label="Bodyweight in kg" />
            kg
          </label>
          <button className="h-10 rounded-xl bg-volt px-4 font-extrabold text-bg">Save</button>
        </form>
      ) : (
        <button onClick={() => setWeighing(true)} className="flex items-center justify-between rounded-2xl border border-line px-4 py-3.5 text-left">
          <span className="text-sm font-semibold">{bw ? `Weighed in at ${fmt(bw.weight)} kg today` : "Log today's bodyweight"}</span>
          <span className="text-volt">
            <Icon d={bw ? ICON.check : ICON.plus} size={18} />
          </span>
        </button>
      )}
    </>
  );
}

function NoPlan({ onEmpty }: { onEmpty: () => void }) {
  return (
    <>
      <div className="flex flex-col gap-1">
        <span className="eyebrow text-volt">{prettyDay(localDay())}</span>
        <h1 className="display text-[34px]">Welcome to SetStack</h1>
        <span className="text-sm text-mute">Build your week once. Each day then shows up here as a route of stations.</span>
      </div>
      <RackedBar sign="EMPTY RACK" />
      <Link href="/plan" className="flex h-[58px] items-center justify-center rounded-2xl bg-volt text-lg font-extrabold text-bg">
        Build your week
      </Link>
      <button onClick={onEmpty} className="h-9 self-center text-sm text-mute underline">
        or start an empty workout
      </button>
    </>
  );
}
