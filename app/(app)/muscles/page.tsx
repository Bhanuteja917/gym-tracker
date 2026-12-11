"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useRef, useState } from "react";
import { BodyMap, type MapLevel, type MuscleRef } from "@/components/BodyMap";
import { Glyph, Icon, ICON } from "@/components/Glyph";
import { Gate } from "@/components/Shell";
import { Segmented } from "@/components/ui";
import { addDays, localDay, weekStart } from "@/lib/day";
import { setsFor, setsPerMuscle } from "@/lib/derive";
import { fmt } from "@/lib/loaders";
import { GROUP, MUSCLE, musclesIn, REGION, REGIONS } from "@/lib/muscles";
import { useAppState } from "@/lib/store";
import type { Data, Exercise } from "@/lib/types";

export default function MusclesPage() {
  return (
    <Gate>
      <Suspense>
        <Explorer />
      </Suspense>
    </Gate>
  );
}

const WEEK_FULL = 10; // sets a week that colors a muscle fully

/** ?m=muscle, ?g=group or ?r=region preselects. */
function fromParams(q: URLSearchParams): MuscleRef | null {
  const m = q.get("m"), g = q.get("g"), r = q.get("r");
  if (m && MUSCLE[m]) return { kind: "muscle", id: m };
  if (g && GROUP[g]) return { kind: "group", id: g };
  if (r && REGION[r]) return { kind: "region", id: r };
  return null;
}

function Explorer() {
  const d = useAppState().data!;
  const router = useRouter();
  const q = useSearchParams();
  const [sel, setSel] = useState<MuscleRef | null>(() => fromParams(q));
  const [level, setLevel] = useState<MapLevel>(() => (sel?.kind === "muscle" ? "advanced" : "basic"));

  const today = localDay();
  const from = weekStart(today, d.profile.weekStarts ?? 1);
  const week = useMemo(() => setsPerMuscle(d, from, today), [d, from, today]);

  const mapRef = useRef<HTMLDivElement>(null);
  /** From the list: select, then bring the map and details into view. */
  const show = (ref: MuscleRef) => {
    setSel(ref);
    if (ref.kind === "muscle") setLevel("advanced");
    mapRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const pick = (ref: MuscleRef) => {
    setSel((cur) => (cur && cur.kind === ref.kind && cur.id === ref.id ? null : ref));
    if (ref.kind === "muscle") setLevel("advanced");
  };

  const heat = useMemo(() => {
    if (sel) return Object.fromEntries(musclesIn(sel.id, sel.kind).map((m) => [m, 1]));
    return Object.fromEntries(Object.entries(week).map(([m, n]) => [m, Math.min(1, n / WEEK_FULL)]));
  }, [sel, week]);

  return (
    <div className="flex flex-1 flex-col gap-4 px-[18px] pb-10 pt-4">
      <button onClick={() => router.back()} className="flex h-11 items-center gap-1 self-start text-sm font-semibold">
        <Icon d={ICON.back} size={18} /> Back
      </button>
      <div className="flex flex-col gap-1">
        <span className="eyebrow text-volt">Muscle map</span>
        <h1 className="display text-[32px]">Know what you train</h1>
        <span className="text-sm text-mute">Tap the body or the list. Basic shows the 19 gym groups; Advanced splits them into 36 muscles.</span>
      </div>

      <Segmented
        label="Detail"
        value={level}
        onPick={setLevel}
        options={[
          { id: "basic", label: "Basic · 19 groups" },
          { id: "advanced", label: "Advanced · 36 muscles" },
        ]}
      />

      <div ref={mapRef} className="flex scroll-mt-2 flex-col gap-1.5">
        <BodyMap level={level} heat={heat} selected={sel} onPick={pick} />
        <span className="text-center text-xs text-dim">
          {sel ? "Tap it again to clear" : `Colored by sets this week · full at ${WEEK_FULL}`}
        </span>
      </div>

      {sel && <Details d={d} sel={sel} from={from} today={today} onPick={show} />}

      <Tree d={d} week={week} from={from} today={today} sel={sel} onPick={show} />

      <p className="text-xs text-dim">Muscle outlines traced from the js-rich-body-highlighter illustration (MIT License, © 2026 js-rich-body-highlighter contributors).</p>
    </div>
  );
}

function Details({ d, sel, from, today, onPick }: { d: Data; sel: MuscleRef; from: string; today: string; onPick: (r: MuscleRef) => void }) {
  const [all, setAll] = useState(false);
  const muscles = musclesIn(sel.id, sel.kind);
  const m = sel.kind === "muscle" ? MUSCLE[sel.id] : null;
  const g = sel.kind === "group" ? GROUP[sel.id] : m ? GROUP[m.group] : null;
  const r = sel.kind === "region" ? REGION[sel.id] : REGION[(g ?? GROUP[MUSCLE[muscles[0]].group]).region];
  const name = m?.name ?? (sel.kind === "group" ? g!.name : r.name);
  const sub = m ? m.full : sel.kind === "group" ? `${g!.muscles.length > 1 ? `${g!.muscles.length} muscles` : MUSCLE[g!.muscles[0]].full}` : `${r.groups.length} gym groups`;
  const parts: MuscleRef[] =
    sel.kind === "region" ? r.groups.map((id) => ({ kind: "group" as const, id })) : sel.kind === "group" && g!.muscles.length > 1 ? g!.muscles.map((id) => ({ kind: "muscle" as const, id })) : [];

  const want = new Set(muscles);
  const planned = new Set(d.plan.days.flatMap((x) => x.items.map((i) => i.exerciseId)));
  const byPlan = (a: Exercise, b: Exercise) => Number(planned.has(b.id)) - Number(planned.has(a.id)) || a.name.localeCompare(b.name);
  const main = d.exercises.filter((e) => e.primaryMuscles.some((x) => want.has(x))).sort(byPlan);
  const helps = d.exercises.filter((e) => !main.includes(e) && e.secondaryMuscles.some((x) => want.has(x))).sort(byPlan);
  const thisWeek = setsFor(d, from, today, muscles);
  const month = setsFor(d, addDays(today, -27), today, muscles);

  const crumbs: MuscleRef[] = [{ kind: "region", id: r.id }];
  if (g && g.id !== r.id && sel.kind !== "region") crumbs.push({ kind: "group", id: g.id });
  const label = (x: MuscleRef) => (x.kind === "region" ? REGION[x.id].name : x.kind === "group" ? GROUP[x.id].name : MUSCLE[x.id].name);

  const row = (e: Exercise) => (
    <Link key={e.id} href={`/exercise?id=${e.id}`} className="flex items-center gap-3 rounded-xl px-1 py-2 active:bg-bg">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-bg">
        <Glyph kind={e.loader} size={18} />
      </span>
      <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{e.name}</span>
      {planned.has(e.id) && <span className="shrink-0 rounded-full bg-[#3A3A1E] px-2 py-0.5 text-[11px] font-bold text-volt">In your plan</span>}
    </Link>
  );

  return (
    <section className="flex flex-col gap-3 rounded-2xl bg-card p-4">
      <div className="flex flex-col gap-0.5">
        <span className="eyebrow flex flex-wrap gap-1 text-mute">
          {crumbs.map((c, i) => (
            <span key={c.kind + c.id}>
              {i > 0 && "› "}
              <button onClick={() => onPick(c)} className="underline-offset-2 hover:underline">
                {label(c)}
              </button>
            </span>
          ))}
        </span>
        <h2 className="text-[24px] font-extrabold leading-tight">{name}</h2>
        <span className="text-sm text-mute">{sub}</span>
      </div>

      {parts.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {parts.map((p) => (
            <button key={p.id} onClick={() => onPick(p)} className="flex h-[30px] items-center rounded-full bg-bg px-3 text-[13px] font-bold">
              {label(p)}
            </button>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <div className="flex flex-col rounded-xl bg-bg p-3">
          <span className="text-xs text-mute">This week</span>
          <span className="tnum text-xl font-extrabold">{fmt(thisWeek)} sets</span>
        </div>
        <div className="flex flex-col rounded-xl bg-bg p-3">
          <span className="text-xs text-mute">Last 4 weeks</span>
          <span className="tnum text-xl font-extrabold">{fmt(month)} sets</span>
        </div>
      </div>

      <div className="flex flex-col">
        <span className="eyebrow text-mute">Main mover in · {main.length}</span>
        {main.length === 0 && <span className="py-2 text-sm text-mute">No exercise in your library lists this as a main muscle yet.</span>}
        {(all ? main : main.slice(0, 6)).map(row)}
      </div>
      {helps.length > 0 && (
        <div className="flex flex-col">
          <span className="eyebrow text-mute">Also helps in · {helps.length}</span>
          {(all ? helps : helps.slice(0, 4)).map(row)}
        </div>
      )}
      {(main.length > 6 || helps.length > 4) && (
        <button onClick={() => setAll((x) => !x)} className="h-9 text-sm font-semibold text-mute underline">
          {all ? "Show fewer" : "Show all exercises"}
        </button>
      )}
    </section>
  );
}

/** Regions, their gym groups and the muscles in each, with this week's sets. */
function Tree({ d, week, from, today, sel, onPick }: { d: Data; week: Record<string, number>; from: string; today: string; sel: MuscleRef | null; onPick: (r: MuscleRef) => void }) {
  const on = (kind: MuscleRef["kind"], id: string) => sel?.kind === kind && sel.id === id;
  return (
    <section className="flex flex-col gap-2">
      <span className="eyebrow text-mute">Groups and muscles · sets this week</span>
      {REGIONS.map((r) => (
        <div key={r.id} className="flex flex-col gap-1 rounded-2xl bg-card p-3">
          <button onClick={() => onPick({ kind: "region", id: r.id })} className={`flex items-center justify-between rounded-lg px-1 text-left ${on("region", r.id) ? "text-volt" : ""}`}>
            <span className="text-[17px] font-extrabold">{r.name}</span>
            <span className="tnum text-[13px] text-mute">{fmt(setsFor(d, from, today, musclesIn(r.id, "region")))}</span>
          </button>
          {r.groups.map((gid) => {
            const g = GROUP[gid];
            const solo = g.muscles.length === 1;
            const showHeader = !(r.groups.length === 1);
            return (
              <div key={gid} className="flex flex-col gap-1 pl-1">
                {showHeader && (
                  <button onClick={() => onPick(solo ? { kind: "muscle", id: g.muscles[0] } : { kind: "group", id: gid })} className={`flex items-center justify-between text-left text-[15px] font-bold ${on("group", gid) || (solo && on("muscle", g.muscles[0])) ? "text-volt" : ""}`}>
                    <span>{g.name}</span>
                    <span className="tnum text-[13px] font-normal text-mute">{fmt(setsFor(d, from, today, g.muscles))}</span>
                  </button>
                )}
                {!solo && (
                  <div className="flex flex-wrap gap-1.5 pb-1">
                    {g.muscles.map((m) => (
                      <button
                        key={m}
                        onClick={() => onPick({ kind: "muscle", id: m })}
                        className={`flex h-[30px] items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold ${on("muscle", m) ? "bg-volt text-bg" : "bg-bg"}`}
                      >
                        {MUSCLE[m].name}
                        {week[m] ? <span className={`tnum ${on("muscle", m) ? "" : "text-volt"}`}>{fmt(week[m])}</span> : null}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </section>
  );
}
