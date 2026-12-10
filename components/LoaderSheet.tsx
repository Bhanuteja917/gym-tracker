"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { describe, detailOf, fmt, initialState, LOADER_SHORT, resolve, weightOf, type LoadState } from "@/lib/loaders";
import type { Exercise, Gym } from "@/lib/types";
import { Icon, ICON } from "./Glyph";
import { LoaderControls, LoaderDiagram } from "./loaders/Loaders";
import { CloseButton, Sheet, Strip } from "./ui";

const REPS = Array.from({ length: 30 }, (_, i) => i + 1);

export type LoaderResult = { weight: number; reps: number; detail: Record<string, unknown> };

/**
 * Full-screen loader for one set: the equipment diagram, its controls, a reps
 * strip and the Log button. Used for new sets and for editing a logged one.
 */
export function LoaderSheet({
  exercise,
  gym,
  bodyweight,
  eyebrow,
  lastText,
  weight,
  detail,
  reps,
  mode = "log",
  onLog,
  onDelete,
  onClose,
}: {
  exercise: Exercise;
  gym: Gym;
  bodyweight: number | null;
  eyebrow: string;
  lastText: string | null;
  weight: number | null;
  detail: Record<string, unknown> | null;
  reps: number;
  mode?: "log" | "edit";
  onLog: (r: LoaderResult) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const r = useMemo(() => resolve(exercise, gym, bodyweight), [exercise, gym, bodyweight]);
  const [s, setS] = useState<LoadState>(() => initialState(r, weight, detail));
  const [rep, setRep] = useState(Math.max(1, Math.min(30, reps)));
  const [lifting, setLifting] = useState(false);
  const { total, sub } = describe(r, s);

  const log = () => {
    if (lifting) return;
    setLifting(true);
    if (navigator.vibrate) navigator.vibrate(30);
    const result = { weight: weightOf(r, s), reps: rep, detail: detailOf(r, s) };
    setTimeout(() => onLog(result), 850);
  };

  return (
    <Sheet onClose={onClose} title={`Load ${exercise.name}`}>
      <div className="flex flex-1 flex-col gap-3.5 px-[18px] pb-7 pt-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="eyebrow text-volt">
              {LOADER_SHORT[exercise.loader]} · {eyebrow}
            </span>
            <h1 className="line-clamp-2 text-[26px] font-extrabold leading-[1.1] [font-stretch:85%]">{exercise.name}</h1>
            <span className="text-sm text-mute">{lastText ?? "First time on this one"}</span>
          </div>
          <div className="flex shrink-0 gap-2">
            {exercise.videoUrl ? (
              <a href={exercise.videoUrl} target="_blank" rel="noreferrer" className="flex h-11 items-center gap-1.5 rounded-xl bg-card px-3 text-[13px] font-semibold">
                <Icon d={ICON.play} size={12} />
                Form
              </a>
            ) : (
              <Link href={`/exercise?id=${exercise.id}`} className="flex h-11 items-center rounded-xl bg-card px-3 text-[13px] font-semibold">
                Setup
              </Link>
            )}
            <CloseButton onClick={onClose} />
          </div>
        </div>

        <div className="flex flex-col items-center gap-0.5">
          <div className="flex items-baseline gap-1.5">
            <span className="display tnum text-[84px] leading-[0.9] [font-stretch:70%]">{fmt(total)}</span>
            <span className="text-[22px] font-bold text-mute">kg</span>
          </div>
          <span className="text-sm text-mute">{sub}</span>
        </div>

        <div className="relative flex h-[210px] shrink-0 items-center justify-center overflow-visible">
          <LoaderDiagram r={r} s={s} set={setS} lifting={lifting} />
        </div>

        <LoaderControls r={r} s={s} set={setS} lifting={lifting} />

        <div className="flex flex-col gap-2">
          <span className="eyebrow text-mute">Reps</span>
          <Strip label="Reps" items={REPS} value={rep} onPick={setRep} />
        </div>

        <div className="flex-1" />
        <div className="flex gap-2">
          {mode === "edit" && onDelete && (
            <button onClick={onDelete} className="h-[58px] rounded-2xl border border-line px-5 text-base font-bold text-warn">
              Delete
            </button>
          )}
          <button
            onClick={log}
            className={`h-[58px] flex-1 rounded-2xl text-lg font-extrabold text-bg transition-colors ${lifting ? "bg-good" : "bg-volt"}`}
          >
            {lifting ? (mode === "edit" ? "Saved" : "Logged, nice work") : `${mode === "edit" ? "Save" : "Log"} ${fmt(total)} kg × ${rep}`}
          </button>
        </div>
      </div>
    </Sheet>
  );
}
