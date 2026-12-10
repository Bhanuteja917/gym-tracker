"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { init, outboxSize, useAppState } from "@/lib/store";
import { Icon, ICON } from "./Glyph";

const TABS = [
  { href: "/", label: "Today", d: "M6 4v16M18 4v16M3 8v8M21 8v8M6 12h12" },
  { href: "/plan", label: "Plan", d: "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM3 10h18M8 3v4M16 3v4" },
  { href: "/progress", label: "Progress", d: "M3 17l6-6 4 4 8-8M15 7h6v6" },
  { href: "/me", label: "Me", d: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" },
];

export function TabBar() {
  const path = usePathname();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-edge bg-deep/95 backdrop-blur" style={{ paddingBottom: "max(env(safe-area-inset-bottom), 10px)" }}>
      <div className="mx-auto flex max-w-[480px] justify-around pt-1.5">
        {TABS.map((t) => {
          const on = t.href === "/" ? path === "/" : path.startsWith(t.href);
          return (
            <Link key={t.href} href={t.href} className={`flex h-12 min-w-16 flex-col items-center justify-center gap-[3px] text-[11px] ${on ? "font-extrabold text-volt" : "font-semibold text-dim"}`} aria-current={on ? "page" : undefined}>
              <Icon d={t.d} />
              {t.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

/** Small status pill: offline, or changes waiting to sync. */
export function SyncBadge() {
  const s = useAppState();
  const pending = outboxSize(s.outbox);
  if (s.online && (pending === 0 || !s.error)) return null;
  return (
    <div className="pointer-events-none fixed left-1/2 top-2 z-40 -translate-x-1/2" style={{ marginTop: "env(safe-area-inset-top)" }}>
      <div className="flex items-center gap-1.5 rounded-full bg-card/95 px-3 py-1.5 text-xs font-semibold text-mute shadow-lg">
        {!s.online && <Icon d={ICON.cloudOff} size={14} />}
        {!s.online ? `Offline${pending ? ` · ${pending} to sync` : ""}` : `${pending} waiting to sync`}
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const s = useAppState();
  const router = useRouter();
  const path = usePathname();
  const showTabs = !path.startsWith("/workout") && !path.startsWith("/exercise");

  useEffect(() => {
    init();
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (s.signedOut) router.replace("/sign-in");
  }, [s.signedOut, router]);

  return (
    <>
      <SyncBadge />
      <main className={`mx-auto flex min-h-dvh max-w-[480px] flex-col ${showTabs ? "pb-24" : ""}`} style={{ paddingTop: "env(safe-area-inset-top)" }}>
        {children}
      </main>
      {showTabs && <TabBar />}
    </>
  );
}

/** Shown while the cache loads, or when there's no cached data and no network. */
export function Gate({ children }: { children: React.ReactNode }) {
  const s = useAppState();
  if (s.data) return <>{children}</>;
  if (!s.ready || s.syncing || (s.online && !s.error)) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-mute" aria-busy="true">
        <span className="animate-pulse text-sm font-semibold">Loading your training…</span>
      </div>
    );
  }
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      <p className="text-lg font-bold">{s.online ? "Couldn't load your data" : "You're offline"}</p>
      <p className="text-sm text-mute">
        {s.online ? "Something went wrong talking to the server." : "SetStack needs a connection once to download your plan. After that it works offline."}
      </p>
      <button onClick={() => location.reload()} className="mt-2 h-11 rounded-xl bg-card px-5 text-sm font-bold">
        Try again
      </button>
    </div>
  );
}
