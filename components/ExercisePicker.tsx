"use client";

import { useMemo, useState } from "react";
import { uuid } from "@/lib/day";
import { GROUP, groupsOf, MUSCLE, MUSCLES, musclesIn } from "@/lib/muscles";
import { LOADER_LABEL } from "@/lib/loaders";
import { saveOwnExercise } from "@/lib/store";
import type { Exercise, LoaderKind } from "@/lib/types";
import { BodyMap, type MapLevel, type MuscleRef } from "./BodyMap";
import { Glyph, Icon, ICON } from "./Glyph";
import { CloseButton, Sheet } from "./ui";

const KINDS: LoaderKind[] = ["barbell", "smith", "pin", "cable", "dumbbell", "bodyweight", "dial"];

export function ExercisePicker({ exercises, onPick, onClose, title = "Add an exercise" }: { exercises: Exercise[]; onPick: (e: Exercise) => void; onClose: () => void; title?: string }) {
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState<LoaderKind | null>(null);
  const [level, setLevel] = useState<MapLevel>("basic");
  const [picked, setPicked] = useState<MuscleRef[]>([]);
  const [showMap, setShowMap] = useState(true);

  const want = useMemo(() => new Set(picked.flatMap((r) => musclesIn(r.id, r.kind))), [picked]);
  const heat = useMemo(() => Object.fromEntries([...want].map((m) => [m, 1])), [want]);
  const toggle = (ref: MuscleRef) => setPicked((p) => (p.some((x) => x.kind === ref.kind && x.id === ref.id) ? p.filter((x) => !(x.kind === ref.kind && x.id === ref.id)) : [...p, ref]));
  const refName = (r: MuscleRef) => (r.kind === "group" ? GROUP[r.id]?.name : MUSCLE[r.id]?.name) ?? r.id;

  // Search narrows by text; the map splits what's left into main movers and helpers.
  const { main, helps } = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const found = exercises.filter((e) => {
      const hay = `${e.name} ${LOADER_LABEL[e.loader]} ${groupsOf(e.primaryMuscles).map((g) => g.name).join(" ")} ${MUSCLES.filter((m) => e.primaryMuscles.includes(m.id)).map((m) => m.name).join(" ")}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    if (!want.size) return { main: found, helps: [] as Exercise[] };
    const main = found.filter((e) => e.primaryMuscles.some((m) => want.has(m)));
    const helps = found.filter((e) => !main.includes(e) && e.secondaryMuscles.some((m) => want.has(m)));
    return { main, helps };
  }, [exercises, q, want]);

  const create = (loader: LoaderKind) => {
    const name = q.trim();
    if (!name) return;
    // A new exercise made while filtering by muscle starts with those as its main muscles.
    const ex = { id: uuid(), name, loader, loaderConfig: {}, primaryMuscles: [...want], secondaryMuscles: [], videoUrl: null, notes: null, archived: false };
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
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, equipment or muscle" className="h-full flex-1 bg-transparent text-base text-ink outline-none placeholder:text-dim" />
        </label>
        {picked.length > 0 && (
          <div className="-mx-[18px] flex gap-1.5 overflow-x-auto px-[18px] [scrollbar-width:none]">
            {picked.map((r) => (
              <button key={r.kind + r.id} onClick={() => toggle(r)} aria-label={`Remove ${refName(r)} filter`} className="flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-volt pl-3 pr-2 text-[13px] font-bold text-bg">
                {refName(r)} <Icon d={ICON.close} size={13} />
              </button>
            ))}
            <button onClick={() => setPicked([])} className="h-8 shrink-0 px-2 text-[13px] font-semibold text-mute underline">
              Clear
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2 px-[18px] pb-2">
        <div className="flex items-center justify-between">
          <span className="eyebrow text-mute">Filter by muscle</span>
          <div className="flex items-center gap-1">
            {showMap && (
              <div role="radiogroup" aria-label="Map detail" className="flex rounded-full bg-card p-0.5">
                {(["basic", "advanced"] as const).map((l) => (
                  <button key={l} role="radio" aria-checked={level === l} onClick={() => setLevel(l)} className={`h-7 rounded-full px-2.5 text-[12px] font-bold ${level === l ? "bg-ink text-bg" : "text-mute"}`}>
                    {l === "basic" ? "Groups" : "Muscles"}
                  </button>
                ))}
              </div>
            )}
            <button onClick={() => setShowMap((x) => !x)} className="h-8 px-2 text-[12px] font-semibold text-mute underline">
              {showMap ? "Hide map" : "Show map"}
            </button>
          </div>
        </div>
        {showMap && (
          <div className="mx-auto w-full max-w-[270px]">
            <BodyMap level={level} heat={heat} onPick={toggle} />
          </div>
        )}
      </div>

      <ul className="flex flex-col px-[18px] pb-8">
        {want.size > 0 && (
          <li className="eyebrow pt-2 text-mute">
            Main mover · {main.length}
          </li>
        )}
        {main.map((e) => (
          <Row key={e.id} e={e} want={want} onPick={onPick} />
        ))}
        {want.size > 0 && main.length === 0 && <li className="py-3 text-sm text-mute">Nothing in your library works this as a main muscle{q.trim() ? " with that search" : ""}.</li>}
        {helps.length > 0 && (
          <>
            <li className="eyebrow pt-5 text-mute">Also works it · {helps.length}</li>
            {helps.map((e) => (
              <Row key={e.id} e={e} want={want} onPick={onPick} />
            ))}
          </>
        )}
        {q.trim() && (
          <li className="mt-4 flex flex-col gap-2 rounded-2xl bg-card p-4">
            <span className="font-bold">Create “{q.trim()}”</span>
            <span className="text-[13px] text-mute">
              Pick its equipment.{" "}
              {want.size ? `It starts with ${picked.map(refName).join(", ")} as main muscles.` : "You can add muscles and a video link later."}
            </span>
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

function Row({ e, want, onPick }: { e: Exercise; want: Set<string>; onPick: (e: Exercise) => void }) {
  const hits = want.size ? MUSCLES.filter((m) => want.has(m.id) && (e.primaryMuscles.includes(m.id) || e.secondaryMuscles.includes(m.id))).map((m) => m.name) : [];
  return (
    <li>
      <button onClick={() => onPick(e)} className="flex w-full items-center gap-3 border-b border-edge py-3 text-left">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-card">
          <Glyph kind={e.loader} />
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-bold">{e.name}</span>
          <span className="truncate text-[13px] text-mute">
            {LOADER_LABEL[e.loader]}
            {hits.length ? ` · ${hits.join(", ")}` : e.primaryMuscles.length ? ` · ${groupsOf(e.primaryMuscles).map((g) => g.name).join(", ")}` : ""}
          </span>
        </span>
      </button>
    </li>
  );
}
