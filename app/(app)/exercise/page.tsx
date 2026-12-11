"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { Glyph, Icon, ICON } from "@/components/Glyph";
import { Gate } from "@/components/Shell";
import { Segmented, Stepper } from "@/components/ui";
import { BodyMap, exerciseHeat } from "@/components/BodyMap";
import { countsAsSet } from "@/lib/derive";
import { MUSCLE } from "@/lib/muscles";
import { ATTACHMENTS, DEFAULT_GYM, e1rm, fmt, LOADER_LABEL, weightText } from "@/lib/loaders";
import { saveOwnExercise, savePref, useAppState } from "@/lib/store";
import type { Data, Exercise, LoaderConfig, LoaderKind } from "@/lib/types";

const KINDS: LoaderKind[] = ["barbell", "smith", "pin", "cable", "dumbbell", "bodyweight", "dial"];

export default function ExercisePage() {
  return (
    <Gate>
      <Suspense>
        <ExerciseSetup />
      </Suspense>
    </Gate>
  );
}

function youtubeId(url: string): string | null {
  const m = url.match(/(?:youtu\.be\/|v=|shorts\/|embed\/)([\w-]{11})/);
  return m ? m[1] : null;
}

function ExerciseSetup() {
  const id = useSearchParams().get("id");
  const router = useRouter();
  const s = useAppState();
  const d = s.data!;
  const e = d.exercises.find((x) => x.id === id);
  if (!e) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
        <p className="text-lg font-bold">Exercise not found</p>
        <button onClick={() => router.back()} className="h-12 rounded-xl bg-volt px-6 font-extrabold text-bg">
          Go back
        </button>
      </div>
    );
  }
  return <Setup key={e.id} d={d} e={e} />;
}

function save(e: Exercise, patch: Partial<Pick<Exercise, "videoUrl" | "loader" | "loaderConfig" | "notes">>) {
  const next = { ...e, ...patch };
  if (e.own) {
    saveOwnExercise({ id: e.id, name: e.name, loader: next.loader, loaderConfig: next.loaderConfig, primaryMuscles: e.primaryMuscles, secondaryMuscles: e.secondaryMuscles, videoUrl: next.videoUrl, notes: next.notes, archived: false });
  } else {
    savePref({ exerciseId: e.id, videoUrl: next.videoUrl, loader: next.loader, loaderConfig: next.loaderConfig, notes: next.notes });
  }
}

function Setup({ d, e }: { d: Data; e: Exercise }) {
  const router = useRouter();
  const [editingLink, setEditingLink] = useState(!e.videoUrl);
  const gym = { ...DEFAULT_GYM, ...d.profile.gym };
  const cfg: LoaderConfig = e.loaderConfig ?? {};
  const setCfg = (c: LoaderConfig) => save(e, { loaderConfig: c });
  const yt = e.videoUrl ? youtubeId(e.videoUrl) : null;

  const history = useMemo(() => {
    const wById = new Map(d.workouts.map((w) => [w.id, w]));
    const byWorkout = new Map<string, number>();
    let bestSet: { w: number; r: number } | null = null;
    for (const s of d.sets) {
      if (s.exerciseId !== e.id || s.weight == null || !s.reps || !countsAsSet(s)) continue;
      const est = e1rm(s.weight, s.reps);
      byWorkout.set(s.workoutId, Math.max(byWorkout.get(s.workoutId) ?? 0, est));
      if (!bestSet || est > e1rm(bestSet.w, bestSet.r)) bestSet = { w: s.weight, r: s.reps };
    }
    const points = [...byWorkout.entries()]
      .map(([wid, v]) => ({ t: wById.get(wid)?.startedAt ?? "", v }))
      .sort((a, b) => a.t.localeCompare(b.t));
    return { points, bestSet };
  }, [d, e.id]);


  return (
    <div className="flex flex-1 flex-col gap-4 px-[18px] pb-10 pt-4">
      <div className="flex items-center justify-between">
        <button onClick={() => router.back()} className="flex h-11 items-center gap-1 text-sm font-semibold">
          <Icon d={ICON.back} size={18} /> Back
        </button>
      </div>

      {e.videoUrl && !editingLink ? (
        <div className="relative overflow-hidden rounded-2xl bg-card" style={{ aspectRatio: "16 / 9" }}>
          {yt && <img src={`https://i.ytimg.com/vi/${yt}/hqdefault.jpg`} alt="" className="absolute inset-0 h-full w-full object-cover opacity-70" />}
          <a href={e.videoUrl} target="_blank" rel="noreferrer" className="absolute inset-0 flex items-center justify-center" aria-label={`Play form video for ${e.name}`}>
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-ink text-bg">
              <Icon d={ICON.play} size={26} />
            </span>
          </a>
          <button onClick={() => setEditingLink(true)} className="absolute right-2.5 top-2.5 rounded-lg bg-ink px-2.5 py-1.5 text-xs font-bold text-bg">
            Change link
          </button>
          <span className="absolute bottom-2.5 left-3 max-w-[80%] truncate text-xs text-ink/80">{e.videoUrl.replace(/^https?:\/\/(www\.)?/, "")}</span>
        </div>
      ) : (
        <form
          className="flex flex-col gap-2 rounded-2xl bg-card p-4"
          onSubmit={(ev) => {
            ev.preventDefault();
            const v = String(new FormData(ev.currentTarget).get("url")).trim();
            if (v && !/^https?:\/\//.test(v)) return;
            save(e, { videoUrl: v || null });
            setEditingLink(false);
          }}
        >
          <label htmlFor="url" className="eyebrow text-mute">
            Form video link
          </label>
          <div className="flex gap-2">
            <input id="url" name="url" type="url" defaultValue={e.videoUrl ?? ""} placeholder="https://youtu.be/…" className="h-11 min-w-0 flex-1 rounded-lg bg-bg px-3 outline-none focus:ring-2 focus:ring-volt" />
            <button className="h-11 rounded-lg bg-volt px-4 font-extrabold text-bg">Save</button>
          </div>
        </form>
      )}

      <div className="flex flex-col gap-2">
        <h1 className="display text-[32px]">{e.name}</h1>
      </div>

      {(e.primaryMuscles.length > 0 || e.secondaryMuscles.length > 0) && (
        <section className="flex flex-col gap-3 rounded-2xl bg-card p-4">
          <div className="flex items-baseline justify-between">
            <span className="eyebrow text-mute">Muscles it trains</span>
            <Link href={`/muscles?m=${e.primaryMuscles[0] ?? e.secondaryMuscles[0]}`} className="text-[13px] text-mute underline">
              Muscle map
            </Link>
          </div>
          <div className="mx-auto w-full max-w-[300px]">
            <BodyMap heat={exerciseHeat(e.primaryMuscles, e.secondaryMuscles)} />
          </div>
          {[
            { label: "Main", list: e.primaryMuscles, cls: "bg-volt text-bg" },
            { label: "Helps", list: e.secondaryMuscles.filter((m) => !e.primaryMuscles.includes(m)), cls: "bg-bg" },
          ].map(
            (row) =>
              row.list.length > 0 && (
                <div key={row.label} className="flex items-start gap-2">
                  <span className="w-12 shrink-0 pt-1.5 text-xs font-bold text-mute">{row.label}</span>
                  <div className="flex flex-wrap gap-1.5">
                    {row.list.map((m) => (
                      <Link key={m} href={`/muscles?m=${m}`} className={`flex h-[30px] items-center rounded-full px-3 text-[13px] font-bold ${row.cls}`}>
                        {MUSCLE[m]?.name ?? m}
                      </Link>
                    ))}
                  </div>
                </div>
              ),
          )}
        </section>
      )}

      <div className="flex flex-col gap-3 rounded-2xl bg-card p-4">
        <span className="eyebrow text-mute">Equipment · picks the loader</span>
        <div className="grid grid-cols-7 gap-1">
          {KINDS.map((k) => (
            <button
              key={k}
              aria-label={LOADER_LABEL[k]}
              aria-pressed={k === e.loader}
              title={LOADER_LABEL[k]}
              onClick={() => save(e, { loader: k })}
              className={`flex h-11 items-center justify-center rounded-[10px] ${k === e.loader ? "bg-volt text-bg" : "bg-bg"}`}
            >
              <Glyph kind={k} size={20} />
            </button>
          ))}
        </div>
        <span className="text-sm font-bold">{LOADER_LABEL[e.loader]}</span>

        {(e.loader === "barbell" || e.loader === "smith") && (
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm">Bar weight</span>
            <Stepper
              className="max-w-[180px]"
              label={`${fmt(cfg.barKg ?? (e.loader === "smith" ? gym.smithBarKg : gym.barKg))} kg`}
              onDown={() => setCfg({ ...cfg, barKg: Math.max(0, (cfg.barKg ?? (e.loader === "smith" ? gym.smithBarKg : gym.barKg)) - 2.5) })}
              onUp={() => setCfg({ ...cfg, barKg: (cfg.barKg ?? (e.loader === "smith" ? gym.smithBarKg : gym.barKg)) + 2.5 })}
            />
          </div>
        )}
        {e.loader === "cable" && (
          <>
            <Segmented label="Attachment" options={ATTACHMENTS} value={cfg.attachment ?? "d"} onPick={(a) => setCfg({ ...cfg, attachment: a })} />
            <Segmented
              label="Stacks"
              options={[
                { id: "one", label: "One stack" },
                { id: "pair", label: "Both stacks (fly)" },
              ]}
              value={cfg.pair ? "pair" : "one"}
              onPick={(v) => setCfg({ ...cfg, pair: v === "pair" })}
            />
          </>
        )}
        {e.loader === "dumbbell" && (
          <Segmented
            label="Dumbbells"
            options={[
              { id: "pair", label: "A pair" },
              { id: "single", label: "One at a time" },
            ]}
            value={cfg.single ? "single" : "pair"}
            onPick={(v) => setCfg({ ...cfg, single: v === "single" })}
          />
        )}
        {(e.loader === "pin" || e.loader === "cable") && (
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm">Each plate</span>
            <Stepper
              className="max-w-[180px]"
              label={`${fmt(cfg.step ?? (e.loader === "cable" ? gym.cableStep : gym.pinStep))} kg`}
              onDown={() => setCfg({ ...cfg, step: Math.max(1.25, (cfg.step ?? (e.loader === "cable" ? gym.cableStep : gym.pinStep)) - 1.25) })}
              onUp={() => setCfg({ ...cfg, step: (cfg.step ?? (e.loader === "cable" ? gym.cableStep : gym.pinStep)) + 1.25 })}
            />
          </div>
        )}
        <Link href="/me" className="text-[13px] text-mute underline">
          Plates and dumbbells your gym has
        </Link>
      </div>

      <div className="flex items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <span className="eyebrow text-mute">Best set</span>
          {history.bestSet ? (
            <>
              <span className="tnum text-xl font-extrabold">
                {weightText(e, history.bestSet.w)} × {history.bestSet.r}
              </span>
              <span className="text-xs text-mute">est. 1-rep max {fmt(Math.round(e1rm(history.bestSet.w, history.bestSet.r)))} kg</span>
            </>
          ) : (
            <span className="text-sm text-mute">Nothing logged yet</span>
          )}
        </div>
        <Sparkline values={history.points.map((p) => p.v)} />
      </div>
    </div>
  );
}

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const W = 150;
  const H = 48;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * (W - 8) + 4, H - 4 - ((v - min) / span) * (H - 8)]);
  const last = pts[pts.length - 1];
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-label="Estimated 1-rep max over time" role="img">
      <polyline points={pts.map((p) => p.join(",")).join(" ")} fill="none" stroke="#F2C230" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={last[0]} cy={last[1]} r="4" fill="#F2C230" />
    </svg>
  );
}
