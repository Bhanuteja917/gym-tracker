"use client";

// Equipment diagrams, drawn in code so they can show any weight. Each loader
// has a Diagram (what's on the bar / stack / rack) and Controls (how you change
// it). `lifting` plays the short "rep" animation when a set is logged.

import { useState } from "react";
import {
  ATTACHMENTS,
  fmt,
  plateSpec,
  SLEEVE,
  type Attachment,
  type BarState,
  type BodyweightState,
  type DialState,
  type DumbbellState,
  type LoadState,
  type Resolved,
  type StackState,
} from "@/lib/loaders";
import { Segmented, Stepper, Strip } from "../ui";

type P<S> = { r: Resolved; s: S; set: (s: S) => void; lifting: boolean };

const lift = (on: boolean, px: number) => ({ transform: on ? `translateY(-${px}px)` : "none" });

// ------------------------------------------------------------------ bar

function Plates({ plates, side }: { plates: number[]; side: "l" | "r" }) {
  return (
    <div className={`flex items-center ${side === "l" ? "flex-row-reverse" : ""}`}>
      {plates.map((kg, i) => {
        const p = plateSpec(kg);
        return (
          <div
            key={`${i}-${kg}`}
            className={side === "l" ? "anim-in-l" : "anim-in-r"}
            style={{ width: p.w, height: p.h, background: p.c, border: "1px solid #0E0E10", borderRadius: 4, boxSizing: "border-box" }}
          />
        );
      })}
    </div>
  );
}

function BarRow({ plates, shaft, lifting, px }: { plates: number[]; shaft: number; lifting: boolean; px: number }) {
  return (
    <div className="springy relative z-[1] flex items-center justify-center" style={lift(lifting, px)}>
      <div className="h-3 w-[18px] rounded-l-[3px] bg-steel" />
      <Plates plates={plates} side="l" />
      <div className="h-7 w-2 rounded-[2px] bg-[#B9BCC2]" />
      <div className="h-2" style={{ width: shaft, background: "repeating-linear-gradient(90deg, #8D9097 0 3px, #7A7D84 3px 6px)" }} />
      <div className="h-7 w-2 rounded-[2px] bg-[#B9BCC2]" />
      <Plates plates={plates} side="r" />
      <div className="h-3 w-[18px] rounded-r-[3px] bg-steel" />
    </div>
  );
}

export function BarDiagram({ r, s, lifting }: P<BarState>) {
  const sorted = [...s.plates].sort((a, b) => b - a);
  if (r.loader === "smith") {
    return (
      <div className="relative flex h-full w-[354px] items-center justify-center">
        <div className="absolute inset-y-0 left-[104px] w-2.5 border-l border-[#4A4A52] bg-[#34343A]" />
        <div className="absolute inset-y-0 left-[240px] w-2.5 border-l border-[#4A4A52] bg-[#34343A]" />
        <div className="absolute left-[90px] top-0 h-2.5 w-[174px] rounded-[3px] bg-[#44444B]" />
        <div className="absolute bottom-0 left-[90px] h-2.5 w-[174px] rounded-[3px] bg-[#44444B]" />
        <BarRow plates={sorted} shaft={110} lifting={lifting} px={62} />
      </div>
    );
  }
  return (
    <div className="relative flex h-full items-center justify-center">
      <BarRow plates={sorted} shaft={96} lifting={lifting} px={46} />
      <span className="absolute bottom-0 whitespace-nowrap text-xs text-dim">{fmt(r.barKg)} kg bar · plates go on in pairs</span>
    </div>
  );
}

export function BarControls({ r, s, set }: P<BarState>) {
  const width = (list: number[]) => list.reduce((t, k) => t + plateSpec(k).w, 0);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <span className="eyebrow text-mute">Tap to load a pair</span>
        <button
          onClick={() => set({ ...s, plates: s.plates.slice(0, -1) })}
          disabled={!s.plates.length}
          className="h-9 rounded-[10px] border border-line px-3 text-[13px] font-semibold disabled:opacity-40"
        >
          Strip last
        </button>
      </div>
      <div className="flex justify-between gap-1">
        {r.plates.map((kg) => {
          const p = plateSpec(kg);
          const fits = width([...s.plates, kg]) <= SLEEVE;
          return (
            <button
              key={kg}
              aria-label={`Add ${fmt(kg)} kg plates`}
              disabled={!fits}
              onClick={() => set({ ...s, plates: [...s.plates, kg] })}
              className="flex aspect-square max-w-[52px] flex-1 items-center justify-center rounded-full text-[13px] font-extrabold disabled:opacity-30"
              style={{ background: p.c, color: p.fg, border: "3px solid #0E0E10", boxShadow: `0 0 0 2px ${p.c}` }}
            >
              {fmt(kg)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ pin stack

function StackPlates({ count, n, width, maxH, labels, onPick, lifting, px }: { count: number; n: number; width: number; maxH: number; labels: (i: number) => string | null; onPick: (i: number) => void; lifting: boolean; px: number }) {
  const h = Math.max(4, Math.min(11, Math.floor(maxH / count) - 3));
  const every = h >= 9 ? 1 : h >= 6 ? 2 : 4;
  const plate = (i: number) => {
    const sel = i <= n;
    const label = i % every === 0 || (i === 1 && every === 1) ? labels(i) : null;
    return (
      <button
        key={i}
        onClick={() => onPick(i)}
        aria-label={`Move pin to plate ${i}`}
        className="relative rounded-[3px] p-0 transition-colors"
        style={{ width, height: h, background: sel ? "#F2C230" : "#3A3A40" }}
      >
        {label && <span className="absolute -left-[38px] top-1/2 w-8 -translate-y-1/2 text-right text-[10px] font-semibold text-dim">{label}</span>}
        {i === n && <span className="absolute -right-6 top-1/2 h-3 w-5 -translate-y-1/2 rounded-md border-2 border-[#0E0E10] bg-volt" />}
      </button>
    );
  };
  const all = Array.from({ length: count }, (_, i) => i + 1);
  return (
    <div className="relative flex flex-col items-center">
      <div className="absolute -top-1.5 bottom-0 left-1/2 -ml-0.5 w-1 bg-[#5A5A60]" />
      <div className="springy flex flex-col gap-[3px]" style={lift(lifting, px)}>
        <div className="mb-[3px] h-2.5 rounded-t-[5px] rounded-b-[2px] bg-[#5A5A60]" style={{ width }} />
        {all.slice(0, n).map(plate)}
      </div>
      <div className="mt-[3px] flex flex-col gap-[3px]">{all.slice(n).map(plate)}</div>
    </div>
  );
}

export function PinDiagram({ r, s, set, lifting }: P<StackState>) {
  return (
    <div className="flex h-full items-center justify-center pl-8">
      <StackPlates count={r.count} n={s.n} width={170} maxH={180} labels={(i) => fmt(i * r.step)} onPick={(i) => set({ ...s, n: i })} lifting={lifting} px={16} />
    </div>
  );
}

export function PinControls({ r, s, set }: P<StackState>) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2.5">
        <Stepper
          label={`${fmt(s.n * r.step)} kg`}
          downLabel="Pin up one plate"
          upLabel="Pin down one plate"
          onDown={() => set({ ...s, n: Math.max(1, s.n - 1) })}
          onUp={() => set({ ...s, n: Math.min(r.count, s.n + 1) })}
        />
        <button
          onClick={() => set({ ...s, addon: !s.addon })}
          aria-pressed={s.addon}
          className={`h-[52px] w-[118px] rounded-[14px] border-2 text-sm font-bold ${s.addon ? "border-volt bg-volt text-bg" : "border-line text-ink"}`}
        >
          +{fmt(r.addon)} add-on
        </button>
      </div>
      <span className="text-[13px] text-mute">Or tap any plate to move the pin there</span>
    </div>
  );
}

// ------------------------------------------------------------------ cable

function Handle({ att }: { att: Attachment }) {
  if (att === "rope")
    return (
      <div key="rope" className="anim-pop flex gap-1.5">
        <div className="h-14 w-2 rounded bg-[#E3C98F]" />
        <div className="h-14 w-2 rounded bg-[#E3C98F]" />
      </div>
    );
  if (att === "bar") return <div key="bar" className="anim-pop h-2.5 w-20 rounded-[5px] bg-ink" />;
  if (att === "v")
    return (
      <svg key="v" className="anim-pop" width="60" height="40" viewBox="0 0 60 40" aria-hidden="true">
        <path d="M6 36 L30 6 L54 36" stroke="#F4F4F0" strokeWidth="7" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  return <div key="d" className="anim-pop h-[34px] w-11 rounded-b-[20px] border-[6px] border-t-0 border-ink" />;
}

export function CableDiagram({ r, s, set, lifting }: P<StackState>) {
  const cableH = lifting ? 112 : 64;
  return (
    <div className="relative h-full w-[354px]">
      <div className="absolute left-6 top-0 h-1.5 w-[300px] rounded-[3px] bg-[#44444B]" />
      <div className="absolute left-[70px] top-3.5 h-0.5 w-[236px] bg-[#C9C9C2]" />
      <div className="absolute left-[292px] top-0.5 h-7 w-7 rounded-full border-4 border-steel bg-card" />
      <div className="springy absolute left-[305px] top-7 w-0.5 bg-[#C9C9C2]" style={{ height: cableH, transition: "height 0.35s cubic-bezier(.3,1.5,.5,1)" }} />
      <div className="absolute left-[266px] flex w-20 justify-center" style={{ top: 28 + cableH, transition: "top 0.35s cubic-bezier(.3,1.5,.5,1)" }}>
        <Handle att={s.attachment} />
      </div>
      <div className="absolute left-[54px] top-2.5">
        <StackPlates count={r.count} n={s.n} width={80} maxH={170} labels={(i) => fmt(i * r.step)} onPick={(i) => set({ ...s, n: i })} lifting={lifting} px={24} />
      </div>
      {r.pair && <span className="absolute bottom-0 right-0 text-xs text-dim">× 2 stacks</span>}
    </div>
  );
}

export function CableControls({ r, s, set }: P<StackState>) {
  return (
    <div className="flex flex-col gap-2">
      <Segmented label="Attachment" options={ATTACHMENTS} value={s.attachment} onPick={(a) => set({ ...s, attachment: a })} />
      <Stepper
        label={`Pin ${s.n} of ${r.count}`}
        downLabel="Lighter"
        upLabel="Heavier"
        onDown={() => set({ ...s, n: Math.max(1, s.n - 1) })}
        onUp={() => set({ ...s, n: Math.min(r.count, s.n + 1) })}
      />
    </div>
  );
}

// ------------------------------------------------------------------ dumbbells

function Bell({ kg, head, rot, lifting }: { kg: number; head: number; rot: number; lifting: boolean }) {
  return (
    <div
      className="flex flex-col items-center"
      style={{ transform: lifting ? `translateY(-36px) rotate(${rot}deg)` : "none", transformOrigin: "50% 0", transition: "transform 0.45s cubic-bezier(.3,1.4,.5,1)" }}
    >
      <div className="h-[22px] rounded-md border-2 border-[#5A5A60] bg-line" style={{ width: head }} />
      <div className="h-[46px] w-3" style={{ background: "repeating-linear-gradient(0deg, #8D9097 0 3px, #7A7D84 3px 6px)" }} />
      <div className="flex h-[22px] items-center justify-center rounded-md border-2 border-[#5A5A60] bg-line text-xs font-extrabold text-volt" style={{ width: head }}>
        {fmt(kg)}
      </div>
    </div>
  );
}

export function DumbbellDiagram({ r, s, lifting }: P<DumbbellState>) {
  const head = Math.round(Math.min(130, 40 + s.kg * 2.2));
  return (
    <div className="relative flex h-full items-center justify-center">
      <div key={s.kg} className="anim-pop flex items-start" style={{ gap: r.single ? 0 : 72 }}>
        <Bell kg={s.kg} head={head} rot={-8} lifting={lifting} />
        {!r.single && <Bell kg={s.kg} head={head} rot={8} lifting={lifting} />}
      </div>
    </div>
  );
}

export function DumbbellControls({ r, s, set }: P<DumbbellState>) {
  return (
    <div className="flex flex-col gap-2">
      <span className="eyebrow text-mute">Pick from the rack</span>
      <Strip label="Dumbbell weight" items={r.dumbbells} value={s.kg} onPick={(kg) => set({ ...s, kg })} itemClass="h-11 min-w-14" render={(v) => <span className="text-[15px]">{fmt(v)}</span>} />
    </div>
  );
}

// ------------------------------------------------------------------ bodyweight

const DISCS: [number, number, string][] = [
  [25, 108, "#D7263D"],
  [20, 100, "#1E5BD8"],
  [15, 92, "#F2C230"],
  [10, 84, "#2E9E5B"],
  [5, 68, "#F4F4F0"],
  [0, 54, "#4A4A52"],
];

export function BodyweightDiagram({ s, lifting }: P<BodyweightState>) {
  const disc = DISCS.find((d) => s.add >= d[0]) ?? DISCS[DISCS.length - 1];
  return (
    <div className="flex h-full items-center justify-center">
      <div className="springy flex flex-col items-center" style={lift(lifting, 40)}>
        {s.mode !== "assisted" ? (
          <div className="flex flex-col items-center">
            <svg width="220" height="60" viewBox="0 0 220 60" aria-hidden="true">
              <path d="M12 8 Q110 78 208 8" stroke="#8B6B4A" strokeWidth="12" fill="none" strokeLinecap="round" />
              <rect x="100" y="34" width="20" height="14" rx="3" fill="#B9BCC2" />
            </svg>
            {s.mode === "weighted" ? (
              <div className="flex flex-col items-center">
                <div className="w-0 border-l-4 border-dotted border-[#B9BCC2]" style={{ height: lifting ? 26 : 36, transition: "height .3s" }} />
                <div
                  key={disc[0]}
                  className="anim-pop flex items-center justify-center rounded-full border-2 border-[#0E0E10]"
                  style={{ width: disc[1], height: disc[1], background: disc[2], transition: "width .3s, height .3s" }}
                >
                  <div className="h-3.5 w-3.5 rounded-full bg-bg" />
                </div>
              </div>
            ) : (
              <span className="mt-6 text-sm text-mute">Just you. Add weight with the belt.</span>
            )}
          </div>
        ) : (
          <div className="anim-pop flex flex-col items-center gap-2">
            <svg width="60" height="70" viewBox="0 0 60 70" aria-hidden="true" stroke="#F2C230" strokeWidth="6" fill="none" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10 30 L30 10 L50 30" />
              <path d="M10 60 L30 40 L50 60" />
            </svg>
            <div className="h-7 w-[170px] rounded-[10px] border-2 border-[#5A5A60] bg-line" />
            <span className="text-sm text-mute">Knee pad pushes you up by {fmt(s.assist)} kg</span>
          </div>
        )}
      </div>
    </div>
  );
}

export function BodyweightControls({ s, set }: P<BodyweightState>) {
  const key = s.mode === "assisted" ? "assist" : "add";
  return (
    <div className="flex flex-col gap-2">
      <Segmented
        label="Mode"
        options={[
          { id: "assisted", label: "Assisted" },
          { id: "bw", label: "Bodyweight" },
          { id: "weighted", label: "Weighted" },
        ]}
        value={s.mode}
        onPick={(mode) => set({ ...s, mode })}
      />
      <Stepper
        label={s.mode === "bw" ? "No added weight" : `${s.mode === "assisted" ? "−" : "+"}${fmt(s[key])} kg`}
        onDown={() => s.mode !== "bw" && set({ ...s, [key]: Math.max(0, s[key] - 2.5) })}
        onUp={() => s.mode !== "bw" && set({ ...s, [key]: s[key] + 2.5 })}
      />
    </div>
  );
}

// ------------------------------------------------------------------ dial

export function DialDiagram({ s, lifting }: P<DialState>) {
  const ticks = Array.from({ length: 40 }, (_, i) => i);
  return (
    <div className="flex h-full items-center justify-center">
      <div
        className="relative h-[200px] w-[200px] rounded-full border-2 border-line bg-[#202024]"
        style={{ transform: lifting ? "scale(1.06)" : "none", transition: "transform .35s cubic-bezier(.3,1.6,.5,1)" }}
      >
        {ticks.map((i) => (
          <div
            key={i}
            className="absolute left-[97px] top-1.5 w-0.5"
            style={{ height: i % 4 === 0 ? 14 : 7, background: i % 4 === 0 ? "#A6A6A0" : "#4A4A52", transformOrigin: "1px 92px", transform: `rotate(${i * 9}deg)` }}
          />
        ))}
        <div
          className="absolute left-[96px] top-[22px] h-[76px] w-1 rounded-sm bg-volt"
          style={{ transformOrigin: "2px 76px", transform: `rotate(${(s.kg / 50) * 360}deg)`, transition: "transform .5s cubic-bezier(.3,1.5,.5,1)" }}
        />
        <div className="absolute left-[50px] top-[50px] flex h-[100px] w-[100px] flex-col items-center justify-center rounded-full bg-card">
          <span className="text-xs text-mute">one turn</span>
          <span className="text-base font-extrabold">50 kg</span>
        </div>
      </div>
    </div>
  );
}

export function DialControls({ s, set }: P<DialState>) {
  const [typing, setTyping] = useState(false);
  const nudge = (d: number) => set({ ...s, kg: Math.max(0, Math.round((s.kg + d) * 100) / 100) });
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-4 gap-1.5">
        {[-5, -1.25, 1.25, 5].map((d) => (
          <button key={d} onClick={() => nudge(d)} className="h-[52px] rounded-xl bg-card text-[17px] font-extrabold">
            {d > 0 ? "+" : "−"}
            {fmt(Math.abs(d))}
          </button>
        ))}
      </div>
      {typing ? (
        <input
          autoFocus
          inputMode="decimal"
          defaultValue={fmt(s.kg)}
          aria-label="Exact weight in kg"
          onBlur={(e) => {
            const v = parseFloat(e.target.value.replace(",", "."));
            if (Number.isFinite(v) && v >= 0) set({ ...s, kg: Math.round(v * 100) / 100 });
            setTyping(false);
          }}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          className="h-11 rounded-xl bg-card px-3 text-lg font-bold outline-none ring-volt focus:ring-2"
        />
      ) : (
        <button onClick={() => setTyping(true)} className="self-start text-[13px] text-mute underline">
          Type an exact weight
        </button>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ registry

export function LoaderDiagram(p: P<LoadState>) {
  const { s } = p;
  switch (s.kind) {
    case "bar":
      return <BarDiagram {...(p as P<BarState>)} />;
    case "stack":
      return p.r.loader === "cable" ? <CableDiagram {...(p as P<StackState>)} /> : <PinDiagram {...(p as P<StackState>)} />;
    case "dumbbell":
      return <DumbbellDiagram {...(p as P<DumbbellState>)} />;
    case "bw":
      return <BodyweightDiagram {...(p as P<BodyweightState>)} />;
    default:
      return <DialDiagram {...(p as P<DialState>)} />;
  }
}

export function LoaderControls(p: P<LoadState>) {
  const { s } = p;
  switch (s.kind) {
    case "bar":
      return <BarControls {...(p as P<BarState>)} />;
    case "stack":
      return p.r.loader === "cable" ? <CableControls {...(p as P<StackState>)} /> : <PinControls {...(p as P<StackState>)} />;
    case "dumbbell":
      return <DumbbellControls {...(p as P<DumbbellState>)} />;
    case "bw":
      return <BodyweightControls {...(p as P<BodyweightState>)} />;
    default:
      return <DialControls {...(p as P<DialState>)} />;
  }
}
