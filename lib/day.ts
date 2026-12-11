// Dates are the person's local calendar days, as YYYY-MM-DD strings.

export function localDay(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function parseDay(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(day: string, n: number): string {
  const d = parseDay(day);
  d.setDate(d.getDate() + n);
  return localDay(d);
}

/** First day of the week containing `day` (weekStarts: 0 = Sunday, 1 = Monday). */
export function weekStart(day: string, weekStarts = 1): string {
  const wd = parseDay(day).getDay();
  return addDays(day, -((wd - weekStarts + 7) % 7));
}

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const WEEKDAY_SHORT = ["S", "M", "T", "W", "T", "F", "S"];

/** Weekdays in display order, starting from weekStarts (1 = Monday). */
export function weekOrder(weekStarts = 1): number[] {
  return Array.from({ length: 7 }, (_, i) => (weekStarts + i) % 7);
}

export function prettyDay(day: string): string {
  return parseDay(day)
    .toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" })
    .toUpperCase()
    .replace(",", "");
}

/** "Thursday 10 Dec" */
export function dayLabel(day: string): string {
  return parseDay(day).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" }).replace(",", "");
}

/** "18 Nov" */
export function shortDay(day: string): string {
  return parseDay(day).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}

export function uuid(): string {
  return crypto.randomUUID();
}
