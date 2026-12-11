"use client";

import { useId } from "react";
import GEO from "@/lib/bodymap/geometry.json";
import { GROUP, MUSCLE, musclesIn } from "@/lib/muscles";

/*
 * Front and back body map, drawn from vector outlines. Muscle outlines were
 * traced from the js-rich-body-highlighter illustration (MIT License,
 * © 2026 js-rich-body-highlighter contributors). Each outline is drawn for the
 * viewer's left half and mirrored around x = 682.
 */

type View = "front" | "back";
export type MapLevel = "basic" | "advanced";
export type MuscleRef = { kind: "muscle" | "group" | "region"; id: string };

type ViewGeo = {
  silhouette: string;
  fillers: string[];
  muscles: [string, string][];
  fibers: Record<string, string>;
  basic: [string, string][];
  basicFibers: Record<string, string>;
  details: [string, string][];
};
const G = GEO as unknown as { viewBox: string; mirror: string; front: ViewGeo; back: ViewGeo };

/**
 * @param heat muscle id -> 0..1. 1 is a main muscle, about 0.45 a helper; in
 *   the basic level a group shows its strongest muscle.
 * @param selected a muscle, group or region to outline.
 * @param onPick called with the muscle (advanced) or group (basic) tapped.
 */
export function BodyMap({
  level = "advanced",
  heat = {},
  selected = null,
  onPick,
  views = ["front", "back"],
  captions = true,
}: {
  level?: MapLevel;
  heat?: Record<string, number>;
  selected?: MuscleRef | null;
  onPick?: (ref: MuscleRef) => void;
  views?: View[];
  captions?: boolean;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const valueOf = (id: string) => (level === "basic" ? Math.max(0, ...(GROUP[id]?.muscles ?? []).map((m) => heat[m] ?? 0)) : (heat[id] ?? 0));
  const sel = new Set(selected ? musclesIn(selected.id, selected.kind) : []);
  const isSelected = (id: string) => (level === "basic" ? (GROUP[id]?.muscles ?? []).some((m) => sel.has(m)) : sel.has(id));
  const nameOf = (id: string) => (level === "basic" ? GROUP[id]?.name : MUSCLE[id]?.name) ?? id;

  return (
    <div className={`grid gap-1`} style={{ gridTemplateColumns: `repeat(${views.length}, minmax(0, 1fr))` }}>
      {views.map((view) => {
        const V = G[view];
        const parts = level === "basic" ? V.basic : V.muscles;
        const fibers = level === "basic" ? V.basicFibers : V.fibers;
        const sides: [string, string][] = view === "front" ? [["r", ""], ["l", G.mirror]] : [["l", ""], ["r", G.mirror]];
        const id = (k: string) => `${uid}${view}${k}`;
        return (
          <figure key={view} className="flex flex-col items-center gap-1">
            <svg viewBox={G.viewBox} className="h-auto w-full" role="img" aria-label={`${view === "front" ? "Front" : "Back"} of the body`}>
              <defs>
                <radialGradient id={id("m")} cx="45%" cy="40%" r="75%">
                  <stop offset="0%" stopColor="#4A4A53" />
                  <stop offset="100%" stopColor="#323238" />
                </radialGradient>
                <radialGradient id={id("f")} cx="45%" cy="40%" r="75%">
                  <stop offset="0%" stopColor="#2F2F35" />
                  <stop offset="100%" stopColor="#28282D" />
                </radialGradient>
                <radialGradient id={id("h")} cx="45%" cy="40%" r="75%">
                  <stop offset="0%" stopColor="#FFE07A" />
                  <stop offset="100%" stopColor="#D9A20A" />
                </radialGradient>
                {parts.map(([pid, d]) => (
                  <clipPath key={pid} id={id(`c-${pid}`)}>
                    <path d={d} />
                  </clipPath>
                ))}
              </defs>
              <path d={V.silhouette} fill="#26262B" stroke="#0B0B0D" strokeWidth={5} strokeLinejoin="round" />
              {V.fillers.map((d, i) => (
                <path key={i} d={d} fill={`url(#${id("f")})`} stroke="#141417" strokeWidth={3} strokeLinejoin="round" />
              ))}
              {sides.map(([side, tf]) => (
                <g key={side} transform={tf || undefined}>
                  {parts.map(([pid, d]) => {
                    const v = valueOf(pid);
                    return (
                      <g key={pid}>
                        <path
                          d={d}
                          fill={`url(#${id("m")})`}
                          stroke="#111114"
                          strokeWidth={3}
                          strokeLinejoin="round"
                          onClick={onPick ? () => onPick({ kind: level === "basic" ? "group" : "muscle", id: pid }) : undefined}
                          className={onPick ? "cursor-pointer" : undefined}
                        >
                          <title>{nameOf(pid)}</title>
                        </path>
                        {v > 0 && <path d={d} fill={`url(#${id("h")})`} fillOpacity={Math.max(0.2, Math.min(1, v))} pointerEvents="none" />}
                        {fibers[pid] && <path d={fibers[pid]} fill="none" stroke={v > 0 ? "rgba(90,60,0,.28)" : "rgba(0,0,0,.28)"} strokeWidth={1.6} clipPath={`url(#${id(`c-${pid}`)})`} pointerEvents="none" />}
                      </g>
                    );
                  })}
                  {level === "advanced" &&
                    V.details.map(([pid, d]) => (
                      <path key={pid} d={d} fill="none" stroke="#111114" strokeWidth={3.5} strokeLinecap="round" clipPath={`url(#${id(`c-${pid}`)})`} pointerEvents="none" />
                    ))}
                  {parts
                    .filter(([pid]) => isSelected(pid))
                    .map(([pid, d]) => (
                      <path key={`sel-${pid}`} d={d} fill="none" stroke="#F4F2EC" strokeWidth={7} strokeLinejoin="round" pointerEvents="none" />
                    ))}
                </g>
              ))}
            </svg>
            {captions && <figcaption className="eyebrow text-dim">{view === "front" ? "Front" : "Back"}</figcaption>}
          </figure>
        );
      })}
    </div>
  );
}

/** Heat for an exercise: main muscles full, helpers about half. */
export function exerciseHeat(primary: string[], secondary: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const m of secondary) out[m] = 0.42;
  for (const m of primary) out[m] = 1;
  return out;
}
