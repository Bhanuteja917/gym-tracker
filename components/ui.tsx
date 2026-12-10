"use client";

import { useEffect, useRef } from "react";
import { Icon, ICON } from "./Glyph";

export function Stepper({
  label,
  onDown,
  onUp,
  downLabel = "Less",
  upLabel = "More",
  className = "",
}: {
  label: React.ReactNode;
  onDown: () => void;
  onUp: () => void;
  downLabel?: string;
  upLabel?: string;
  className?: string;
}) {
  return (
    <div className={`flex h-[52px] flex-1 items-center justify-between rounded-[14px] bg-card px-1 ${className}`}>
      <button aria-label={downLabel} onClick={onDown} className="h-12 w-10 shrink-0 text-2xl">
        −
      </button>
      <span className="tnum whitespace-nowrap text-[15px] font-bold">{label}</span>
      <button aria-label={upLabel} onClick={onUp} className="h-12 w-10 shrink-0 text-2xl">
        +
      </button>
    </div>
  );
}

/** A horizontal strip of choices that keeps the selected one in view. */
export function Strip<T extends string | number>({
  items,
  value,
  onPick,
  render,
  label,
  itemClass = "h-12 min-w-12",
}: {
  items: T[];
  value: T;
  onPick: (v: T) => void;
  render?: (v: T) => React.ReactNode;
  label: string;
  itemClass?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>("[data-on='true']");
    el?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
  }, [value]);
  return (
    <div ref={ref} role="radiogroup" aria-label={label} className="-mx-[18px] flex snap-x gap-1 overflow-x-auto px-[18px] pb-1 [scrollbar-width:none]">
      {items.map((v) => {
        const on = v === value;
        return (
          <button
            key={String(v)}
            role="radio"
            aria-checked={on}
            data-on={on}
            onClick={() => onPick(v)}
            className={`shrink-0 snap-center rounded-[10px] px-2 text-lg font-extrabold tnum ${itemClass} ${on ? "bg-ink text-bg" : "bg-card text-ink"}`}
          >
            {render ? render(v) : v}
          </button>
        );
      })}
    </div>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onPick,
  label,
}: {
  options: { id: T; label: string }[];
  value: T;
  onPick: (v: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button
          key={o.id}
          role="radio"
          aria-checked={o.id === value}
          onClick={() => onPick(o.id)}
          className={`h-10 rounded-[10px] text-sm font-bold ${o.id === value ? "bg-ink text-bg" : "bg-card text-ink"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Full-screen sheet over the page. */
export function Sheet({ children, onClose, title }: { children: React.ReactNode; onClose: () => void; title: string }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 overflow-y-auto bg-bg">
      <div className="anim-sheet mx-auto flex min-h-dvh max-w-[480px] flex-col" style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}>
        {children}
      </div>
    </div>
  );
}

export function CloseButton({ onClick, label = "Close" }: { onClick: () => void; label?: string }) {
  return (
    <button onClick={onClick} aria-label={label} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-card">
      <Icon d={ICON.close} size={18} />
    </button>
  );
}

export function Disc({ done, current }: { done: boolean; current?: boolean }) {
  return (
    <span
      className={`inline-block h-3.5 w-3.5 rounded-full border-2 ${done ? "border-volt bg-volt" : current ? "border-volt" : "border-line"}`}
      aria-hidden="true"
    />
  );
}
