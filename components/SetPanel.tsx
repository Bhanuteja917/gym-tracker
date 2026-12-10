"use client";

import { useMemo, useState } from "react";
import {
  describe,
  detailOf,
  fmt,
  initialState,
  resolve,
  weightOf,
  type LoadState,
} from "@/lib/loaders";
import type { Exercise, Gym } from "@/lib/types";
import { LoaderControls, LoaderDiagram } from "./loaders/Loaders";
import { Strip } from "./ui";

const REPS = Array.from({ length: 30 }, (_, i) => i + 1);

export type SetValues = {
  weight: number;
  reps: number;
  detail: Record<string, unknown>;
};

/**
 * What the panel is doing:
 * - new: loading the next set. Log ends it; Drop logs these reps and keeps the set going lighter.
 * - open: a set that already has reps in it. Finish logs the last run; Drop again keeps going.
 * - edit: changing a logged set or drop.
 */
export type PanelMode =
  | { kind: "new"; n: number }
  | { kind: "open"; n: number; soFar: number; goal: number | null }
  | { kind: "edit"; label: string };

/**
 * The loader for one set, inline on the workout screen: weight readout, the
 * equipment diagram and its controls, a reps strip, and the actions pinned to
 * the bottom. Re-keyed by the parent for every new set, so its state starts
 * fresh from the prefill each time.
 */
export function SetPanel({
  exercise,
  gym,
  bodyweight,
  weight,
  detail,
  reps,
  mode,
  resting,
  onLog,
  onDrop,
  onEnd,
  onDelete,
  onCancel,
}: {
  exercise: Exercise;
  gym: Gym;
  bodyweight: number | null;
  weight: number | null;
  detail: Record<string, unknown> | null;
  reps: number;
  mode: PanelMode;
  /** Rest countdown, shown under the main button's label until the next set. */
  resting?: string | null;
  onLog: (v: SetValues) => void;
  onDrop?: (v: SetValues) => void;
  onEnd?: () => void;
  onDelete?: () => void;
  onCancel?: () => void;
}) {
  const r = useMemo(
    () => resolve(exercise, gym, bodyweight),
    [exercise, gym, bodyweight],
  );
  const [s, setS] = useState<LoadState>(() => initialState(r, weight, detail));
  const [rep, setRep] = useState(Math.max(1, Math.min(30, reps)));
  const [busy, setBusy] = useState<null | "log" | "drop">(null);
  const { total, sub } = describe(r, s);

  const act = (what: "log" | "drop", fn?: (v: SetValues) => void) => {
    if (busy || !fn) return;
    setBusy(what);
    if (navigator.vibrate) navigator.vibrate(30);
    const v = { weight: weightOf(r, s), reps: rep, detail: detailOf(r, s) };
    setTimeout(() => fn(v), 450);
  };

  const load = `${fmt(total)} kg × ${rep}`;
  const primary =
    mode.kind === "edit"
      ? `Save · ${load}`
      : mode.kind === "open"
        ? `Finish set ${mode.n} · ${load}`
        : `Log set ${mode.n} · ${load}`;
  const after = mode.kind === "open" ? mode.soFar + rep : null;
  const eyebrow =
    mode.kind === "edit"
      ? `Editing ${mode.label.toLowerCase()}`
      : mode.kind === "open"
        ? `Set ${mode.n} · lighter, same set`
        : "";

  return (
    <>
      <div className="flex flex-col gap-3">
        <div className="flex flex-col items-center">
          {mode.kind !== "new" && (
            <span className="eyebrow text-volt">{eyebrow}</span>
          )}
          <div className="flex items-baseline gap-1.5">
            <span className="display tnum text-[56px] leading-[0.95] [font-stretch:70%]">
              {fmt(total)}
            </span>
            <span className="text-lg font-bold text-mute">kg</span>
          </div>
          <span className="text-[13px] text-mute">{sub}</span>
        </div>

        <div className="relative flex h-[142px] shrink-0 items-center justify-center overflow-visible">
          <div className="flex h-[210px] w-full shrink-0 origin-center scale-[0.68] items-center justify-center">
            <LoaderDiagram r={r} s={s} set={setS} lifting={busy === "log"} />
          </div>
        </div>

        <LoaderControls r={r} s={s} set={setS} lifting={busy === "log"} />
      </div>

      <div
        className="sticky bottom-0 z-20 -mx-[18px] mt-auto flex flex-col gap-2 border-t border-edge bg-bg/95 px-[18px] pt-2.5 backdrop-blur"
        style={{ paddingBottom: "max(env(safe-area-inset-bottom), 12px)" }}
      >
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="eyebrow truncate text-mute">
              Reps
              {mode.kind === "open" && (
                <span className="normal-case tracking-normal text-volt">
                  {" "}
                  · {after} in set
                  {mode.goal
                    ? after! >= mode.goal
                      ? ", goal hit"
                      : `, ${mode.goal - after!} short`
                    : ""}
                </span>
              )}
            </span>
            {mode.kind === "open" && onEnd && (
              <button
                onClick={onEnd}
                className="-my-2 h-9 shrink-0 text-[12px] font-semibold text-mute underline"
              >
                End at {mode.soFar} reps
              </button>
            )}
          </div>
          <Strip
            label="Reps"
            items={REPS}
            value={rep}
            onPick={setRep}
            itemClass="h-11 min-w-11"
          />
        </div>
        {mode.kind === "edit" ? (
          <div className="flex gap-2">
            {onDelete && (
              <button
                onClick={onDelete}
                className="h-[58px] rounded-2xl border border-line px-4 text-[15px] font-bold text-warn"
              >
                Delete
              </button>
            )}
            <button
              onClick={onCancel}
              className="h-[58px] rounded-2xl border border-line px-4 text-[15px] font-bold"
            >
              Cancel
            </button>
            <button
              onClick={() => act("log", onLog)}
              className={`h-[58px] flex-1 rounded-2xl px-2 text-base font-extrabold text-bg ${busy ? "bg-good" : "bg-volt"}`}
            >
              {busy ? "Saved" : primary}
            </button>
          </div>
        ) : (
          <div className="flex gap-2">
            <button
              onClick={() => act("drop", onDrop)}
              aria-label={`Do ${rep} reps at ${fmt(total)} kg, then drop the weight in the same set`}
              className={`flex h-[58px] shrink-0 flex-col items-center justify-center rounded-2xl border-2 px-3.5 leading-tight ${busy === "drop" ? "border-good text-good" : "border-volt text-volt"}`}
            >
              <span className="text-[15px] font-extrabold">
                {busy === "drop"
                  ? "Saved"
                  : mode.kind === "open"
                    ? "↓ Again"
                    : "↓ Drop"}
              </span>
              <span className="text-[11px] font-semibold opacity-80">
                same set
              </span>
            </button>
            <button
              onClick={() => act("log", onLog)}
              className={`flex h-[58px] flex-1 flex-col items-center justify-center rounded-2xl px-2 leading-tight text-bg ${busy === "log" ? "bg-good" : "bg-volt"}`}
            >
              <span className="text-base font-extrabold">
                {busy === "log" ? "Logged, nice work" : primary}
              </span>
              {resting && !busy && (
                <span className="tnum text-[12px] font-bold opacity-70">
                  Resting {resting}
                </span>
              )}
            </button>
          </div>
        )}
      </div>
    </>
  );
}
