"use client";

import { useMemo, useState } from "react";
import { uuid } from "@/lib/day";
import { groupsOf, MUSCLES } from "@/lib/muscles";
import { LOADER_LABEL } from "@/lib/loaders";
import { saveOwnExercise } from "@/lib/store";
import type { Exercise, LoaderKind } from "@/lib/types";
import { Glyph, Icon, ICON } from "./Glyph";
import { CloseButton, Sheet } from "./ui";

const KINDS: LoaderKind[] = ["barbell", "smith", "pin", "cable", "dumbbell", "bodyweight", "dial"];

export function ExercisePicker({ exercises, onPick, onClose, title = "Add an exercise" }: { exercises: Exercise[]; onPick: (e: Exercise) => void; onClose: () => void; title?: string }) {
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState<LoaderKind | null>(null);
  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return exercises.filter((e) => {
      const hay = `${e.name} ${LOADER_LABEL[e.loader]} ${groupsOf(e.primaryMuscles).map((g) => g.name).join(" ")} ${MUSCLES.filter((m) => e.primaryMuscles.includes(m.id)).map((m) => m.name).join(" ")}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [exercises, q]);

  const create = (loader: LoaderKind) => {
    const name = q.trim();
    if (!name) return;
    const ex = { id: uuid(), name, loader, loaderConfig: {}, primaryMuscles: [], secondaryMuscles: [], videoUrl: null, notes: null, archived: false };
    saveOwnExercise(ex);
    onPick({ ...ex, own: true });
  };

  return (
    <Sheet onClose={onClose} title={title}>
      <div className="sticky top-0 z-10 flex flex-col gap-3 bg-bg px-[18px] pb-3 pt-6">
        <div className="flex items-center justify-between">
          <h1 className="display text-[28px]">{title}</h1>
          <CloseButton onClick={onClose} />
        </div>
        <label className="flex h-12 items-center gap-2 rounded-xl bg-card px-3 text-mute focus-within:ring-2 focus-within:ring-volt">
          <Icon d={ICON.search} size={18} />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, equipment or muscle" className="h-full flex-1 bg-transparent text-base text-ink outline-none placeholder:text-dim" />
        </label>
      </div>
      <ul className="flex flex-col px-[18px] pb-8">
        {list.map((e) => (
          <li key={e.id}>
            <button onClick={() => onPick(e)} className="flex w-full items-center gap-3 border-b border-edge py-3 text-left">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-card">
                <Glyph kind={e.loader} />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-bold">{e.name}</span>
                <span className="truncate text-[13px] text-mute">
                  {LOADER_LABEL[e.loader]}
                  {e.primaryMuscles.length ? ` · ${groupsOf(e.primaryMuscles).map((g) => g.name).join(", ")}` : ""}
                </span>
              </span>
            </button>
          </li>
        ))}
        {q.trim() && (
          <li className="mt-4 flex flex-col gap-2 rounded-2xl bg-card p-4">
            <span className="font-bold">Create “{q.trim()}”</span>
            <span className="text-[13px] text-mute">Pick its equipment. You can add muscles and a video link later.</span>
            <div className="grid grid-cols-7 gap-1">
              {KINDS.map((k) => (
                <button
                  key={k}
                  aria-label={LOADER_LABEL[k]}
                  title={LOADER_LABEL[k]}
                  onClick={() => (creating === k ? create(k) : setCreating(k))}
                  className={`flex h-11 items-center justify-center rounded-[10px] ${creating === k ? "bg-volt text-bg" : "bg-bg"}`}
                >
                  <Glyph kind={k} size={20} />
                </button>
              ))}
            </div>
            {creating && (
              <button onClick={() => create(creating)} className="mt-1 h-11 rounded-xl bg-volt font-extrabold text-bg">
                Create as {LOADER_LABEL[creating].toLowerCase()}
              </button>
            )}
          </li>
        )}
      </ul>
    </Sheet>
  );
}
