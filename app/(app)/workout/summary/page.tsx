"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Fragment, Suspense, useState } from "react";
import { Gate } from "@/components/Shell";
import { dayLabel } from "@/lib/day";
import { countsAsSet, dropsBySet, previousSameDay, recordsIn, setsOf, workoutVolume } from "@/lib/derive";
import { dropWeightText, fmt, thousands, weightText } from "@/lib/loaders";
import { discardWorkout, resumeWorkout, useAppState } from "@/lib/store";

export default function SummaryPage() {
  return (
    <Gate>
      <Suspense>
        <Summary />
      </Suspense>
    </Gate>
  );
}

function Summary() {
  const id = useSearchParams().get("id");
  const s = useAppState();
  const d = s.data!;
  const w = d.workouts.find((x) => x.id === id);
  const [shared, setShared] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const router = useRouter();

  if (!w) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
        <p className="text-lg font-bold">Workout not found</p>
        <Link href="/" className="flex h-12 items-center rounded-xl bg-volt px-6 font-extrabold text-bg">
          Back to Today
        </Link>
      </div>
    );
  }

  const volume = workoutVolume(d, w.id);
  const prev = previousSameDay(d, w);
  const prevVol = prev ? workoutVolume(d, prev.id) : null;
  const records = recordsIn(d, w.id);
  const all = setsOf(d, w.id);
  const sets = all.filter(countsAsSet);
  const drops = dropsBySet(all);
  const mins = Math.max(1, Math.round(((w.endedAt ? new Date(w.endedAt).getTime() : Date.now()) - new Date(w.startedAt).getTime()) / 60000));
  const unit = volume >= 1000 ? 100 : 20;
  const plates = Math.min(60, Math.floor(volume / unit));
  const diff = prevVol != null ? volume - prevVol : null;

  const line =
    diff == null
      ? `${sets.length} sets logged.`
      : `${diff >= 0 ? "Heavier" : "Lighter"} than last ${w.title}${records.length ? `, with ${records.length === 1 ? "one PR" : `${records.length} PRs`}` : ""}.`;

  const share = async () => {
    const text = [
      `${w.title ?? "Workout"} done in ${mins} min: ${thousands(volume)} kg moved, ${sets.length} sets.`,
      ...records.map((r) => `PR: ${r.exercise.name} ${weightText(r.exercise, r.set.weight)} × ${r.set.reps}`),
      "Logged with SetStack",
    ].join("\n");
    try {
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        setShared("Copied to clipboard");
      }
    } catch {
      // Share sheet dismissed.
    }
  };

  return (
    <div className="flex flex-1 flex-col gap-4 px-[18px] pb-8 pt-6">
      {w.endedAt && (
        <div className="-mb-2 flex justify-end gap-2">
          <Link href={`/workout?id=${w.id}`} className="flex h-10 items-center rounded-xl bg-card px-3.5 text-[13px] font-bold">
            Edit sets
          </Link>
          <button onClick={() => setConfirmDelete(true)} className="h-10 rounded-xl bg-card px-3.5 text-[13px] font-bold text-warn">
            Delete
          </button>
        </div>
      )}
      {confirmDelete && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border-2 border-warn p-3">
          <span className="text-sm">Delete this workout and all {sets.length} of its sets?</span>
          <div className="flex shrink-0 gap-2">
            <button onClick={() => setConfirmDelete(false)} className="h-10 rounded-xl px-3 text-sm font-bold">
              Keep
            </button>
            <button
              onClick={() => {
                discardWorkout(w.id);
                router.replace("/progress");
              }}
              className="h-10 rounded-xl bg-warn px-3 text-sm font-bold text-bg"
            >
              Delete
            </button>
          </div>
        </div>
      )}
      <div className="flex flex-col gap-1">
        <span className="eyebrow text-volt">
          {w.title ?? "Workout"} · {w.endedAt ? `${dayLabel(w.day)} · ${mins} min` : "in progress"}
        </span>
        <h1 className="display text-[34px]">You moved {thousands(volume)} kg</h1>
        <span className="text-sm text-mute">{line}</span>
      </div>

      <div className="flex flex-col items-center gap-2 py-2">
        <div className="grid grid-cols-8 gap-2" aria-label={`${plates} plates of ${unit} kg`}>
          {Array.from({ length: plates }, (_, i) => (
            <span key={i} className="anim-pop flex h-8 w-8 items-center justify-center rounded-full border-2 border-[#0E0E10] bg-[#D7263D]" style={{ animationDelay: `${i * 18}ms`, animationFillMode: "backwards" }}>
              <span className="h-2 w-2 rounded-full bg-bg" />
            </span>
          ))}
        </div>
        <span className="text-xs text-mute">Each plate is {unit} kg you moved today</span>
      </div>

      {records.slice(0, 2).map((r) => (
        <div key={r.set.id} className="flex flex-col gap-1 rounded-2xl border-2 border-volt p-4">
          <span className="eyebrow text-volt">New personal record</span>
          <span className="text-lg font-extrabold">
            {r.exercise.name} {weightText(r.exercise, r.set.weight)} × {r.set.reps}
          </span>
          <span className="text-[13px] text-mute">{r.note}</span>
        </div>
      ))}

      <div className="grid grid-cols-2 gap-2">
        <div className="flex flex-col gap-1 rounded-2xl bg-card p-3.5">
          <span className="text-xs text-mute">{prev ? `vs last ${w.title}` : "Sets"}</span>
          <span className={`tnum text-xl font-extrabold ${diff != null && diff >= 0 ? "text-good" : ""}`}>
            {diff != null ? `${diff >= 0 ? "+" : "−"}${thousands(Math.abs(diff))} kg` : sets.length}
          </span>
        </div>
        <div className="flex flex-col gap-1 rounded-2xl bg-card p-3.5">
          <span className="text-xs text-mute">Time</span>
          <span className="tnum text-xl font-extrabold">{mins} min</span>
        </div>
      </div>

      <details className="rounded-2xl bg-card p-3.5">
        <summary className="cursor-pointer text-sm font-bold">All sets</summary>
        <ul className="mt-2 flex flex-col gap-1 text-sm">
          {sets.map((x) => {
            const e = d.exercises.find((e) => e.id === x.exerciseId);
            return (
              <li key={x.id} className="flex justify-between gap-2">
                <span className="truncate text-mute">{e?.name ?? "Exercise"}</span>
                <span className="tnum shrink-0">
                  {[x, ...(drops.get(x.id) ?? [])].map((seg, i) => (
                    <Fragment key={seg.id}>
                      {i > 0 && <span className="text-volt"> ↓ </span>}
                      {e ? (i > 0 ? dropWeightText(e, seg.weight) : weightText(e, seg.weight)) : fmt(seg.weight ?? 0)} × {seg.reps}
                    </Fragment>
                  ))}
                </span>
              </li>
            );
          })}
        </ul>
      </details>

      <div className="flex-1" />
      {shared && <span className="text-center text-sm text-mute">{shared}</span>}
      <div className="flex gap-2.5">
        <button onClick={share} className="h-14 flex-1 rounded-2xl border-2 border-line text-base font-extrabold">
          Share
        </button>
        <Link href="/" className="flex h-14 flex-[1.4] items-center justify-center rounded-2xl bg-volt text-base font-extrabold text-bg">
          Done
        </Link>
      </div>
      {w.endedAt && !s.activeWorkoutId && (
        <button
          onClick={() => {
            resumeWorkout(w.id);
            location.assign("/workout");
          }}
          className="self-center text-sm text-mute underline"
        >
          Not done? Resume this workout
        </button>
      )}
    </div>
  );
}
