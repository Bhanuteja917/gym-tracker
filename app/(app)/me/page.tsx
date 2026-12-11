"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Gate } from "@/components/Shell";
import { Stepper } from "@/components/ui";
import { authClient } from "@/lib/auth-client";
import { clock, localDay } from "@/lib/day";
import { DEFAULT_GYM, fmt, plateSpec } from "@/lib/loaders";
import { logBodyweight, outboxSize, saveGym, saveRest, signOutLocal, sync, useAppState } from "@/lib/store";
import { DEFAULT_REST, type Gym } from "@/lib/types";

export default function MePage() {
  return (
    <Gate>
      <Me />
    </Gate>
  );
}

const ALL_PLATES = [25, 20, 15, 10, 5, 2.5, 1.25, 0.5];

function Me() {
  const s = useAppState();
  const d = s.data!;
  const router = useRouter();
  const gym: Gym = { ...DEFAULT_GYM, ...d.profile.gym };
  const put = (patch: Partial<Gym>) => saveGym({ ...gym, ...patch });
  const today = localDay();
  const bwToday = d.bodyweight.find((b) => b.day === today);
  const latest = d.bodyweight[d.bodyweight.length - 1];
  const [msg, setMsg] = useState<string | null>(null);
  const dbMax = gym.dumbbells.length ? Math.max(...gym.dumbbells) : 40;
  const dbStep = gym.dumbbells.length > 1 ? gym.dumbbells[1] - gym.dumbbells[0] : 2.5;
  const rack = (max: number, step: number) => Array.from({ length: Math.floor(max / step) }, (_, i) => Math.round((i + 1) * step * 100) / 100);
  const pending = outboxSize(s.outbox);
  const restSets = d.profile.restSets ?? DEFAULT_REST.sets;
  const restExercises = d.profile.restExercises ?? DEFAULT_REST.exercises;

  return (
    <div className="flex flex-1 flex-col gap-4 px-[18px] pb-4 pt-6">
      <div className="flex flex-col gap-1">
        <span className="truncate text-xs font-bold tracking-wide text-volt">{d.user.email}</span>
        <h1 className="display text-[34px]">{d.user.name || "You"}</h1>
      </div>

      <section className="flex flex-col gap-2 rounded-2xl bg-card p-4">
        <span className="eyebrow text-mute">Bodyweight</span>
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const v = parseFloat(String(new FormData(e.currentTarget).get("kg")).replace(",", "."));
            if (Number.isFinite(v) && v > 20 && v < 400) {
              logBodyweight(today, Math.round(v * 10) / 10);
              setMsg("Saved");
            }
          }}
        >
          <label className="flex flex-1 items-center gap-2 text-sm text-mute">
            Today
            <input name="kg" inputMode="decimal" defaultValue={bwToday?.weight ?? latest?.weight ?? ""} aria-label="Bodyweight in kg" className="w-24 rounded-lg bg-bg px-3 py-2.5 text-base font-bold text-ink outline-none focus:ring-2 focus:ring-volt" />
            kg
          </label>
          <button className="h-11 rounded-xl bg-volt px-4 font-extrabold text-bg">Save</button>
        </form>
        <span className="text-xs text-mute">{msg ?? (latest ? `Last weigh-in ${fmt(latest.weight)} kg on ${latest.day}` : "Used for bodyweight exercises like dips and pull-ups.")}</span>
      </section>

      <section className="flex flex-col gap-3 rounded-2xl bg-card p-4">
        <span className="eyebrow text-mute">Rest timer</span>
        <Row label="Between sets">
          <Stepper
            className="max-w-[196px]"
            label={clock(restSets * 1000)}
            downLabel="Shorter rest between sets"
            upLabel="Longer rest between sets"
            onDown={() => saveRest({ restSets: Math.max(0, restSets - 15) })}
            onUp={() => saveRest({ restSets: Math.min(600, restSets + 15) })}
          />
        </Row>
        <Row label="Between exercises">
          <Stepper
            className="max-w-[196px]"
            label={clock(restExercises * 1000)}
            downLabel="Shorter rest between exercises"
            upLabel="Longer rest between exercises"
            onDown={() => saveRest({ restExercises: Math.max(0, restExercises - 15) })}
            onUp={() => saveRest({ restExercises: Math.min(900, restExercises + 15) })}
          />
        </Row>
        <span className="text-xs text-mute">The timer starts when you log a set. An exercise in your plan can set its own rest between sets. Set 0:00 to turn a timer off.</span>
      </section>

      <section className="flex flex-col gap-3 rounded-2xl bg-card p-4">
        <span className="eyebrow text-mute">Your gym</span>
        <Row label="Barbell">
          <Stepper className="max-w-[196px]" label={`${fmt(gym.barKg)} kg`} onDown={() => put({ barKg: Math.max(0, gym.barKg - 2.5) })} onUp={() => put({ barKg: gym.barKg + 2.5 })} />
        </Row>
        <Row label="Smith bar">
          <Stepper className="max-w-[196px]" label={`${fmt(gym.smithBarKg)} kg`} onDown={() => put({ smithBarKg: Math.max(0, gym.smithBarKg - 2.5) })} onUp={() => put({ smithBarKg: gym.smithBarKg + 2.5 })} />
        </Row>
        <div className="flex flex-col gap-2">
          <span className="text-sm">Plates you have</span>
          <div className="flex flex-wrap gap-1.5">
            {ALL_PLATES.map((kg) => {
              const on = gym.plates.includes(kg);
              const p = plateSpec(kg);
              return (
                <button
                  key={kg}
                  aria-pressed={on}
                  onClick={() => put({ plates: on ? gym.plates.filter((x) => x !== kg) : [...gym.plates, kg].sort((a, b) => b - a) })}
                  className="flex h-11 w-11 items-center justify-center rounded-full text-[13px] font-extrabold"
                  style={on ? { background: p.c, color: p.fg, border: "3px solid #0E0E10", boxShadow: `0 0 0 2px ${p.c}` } : { background: "transparent", color: "#8A8A84", border: "2px dashed #3A3A40" }}
                >
                  {fmt(kg)}
                </button>
              );
            })}
          </div>
        </div>
        <Row label="Dumbbells up to">
          <Stepper className="max-w-[196px]" label={`${fmt(dbMax)} kg`} onDown={() => put({ dumbbells: rack(Math.max(dbStep * 2, dbMax - dbStep * 2), dbStep) })} onUp={() => put({ dumbbells: rack(dbMax + dbStep * 2, dbStep) })} />
        </Row>
        <Row label="Dumbbell steps">
          <Stepper className="max-w-[196px]" label={`${fmt(dbStep)} kg`} onDown={() => put({ dumbbells: rack(dbMax, dbStep === 2.5 ? 1 : 2.5) })} onUp={() => put({ dumbbells: rack(dbMax, dbStep === 1 ? 2.5 : 5) })} />
        </Row>
        <Row label="Machine plates">
          <Stepper className="max-w-[196px]" label={`${fmt(gym.pinStep)} kg × ${gym.pinCount}`} onDown={() => put({ pinStep: Math.max(1.25, gym.pinStep - 1.25) })} onUp={() => put({ pinStep: gym.pinStep + 1.25 })} />
        </Row>
        <Row label="Cable plates">
          <Stepper className="max-w-[196px]" label={`${fmt(gym.cableStep)} kg × ${gym.cableCount}`} onDown={() => put({ cableStep: Math.max(1.25, gym.cableStep - 1.25) })} onUp={() => put({ cableStep: gym.cableStep + 1.25 })} />
        </Row>
      </section>

      <section className="flex flex-col gap-2 rounded-2xl bg-card p-4 text-sm">
        <span className="eyebrow text-mute">Sync</span>
        <span>{!s.online ? "Offline. Everything you log is saved on this phone and syncs when you're back online." : pending ? `${pending} change${pending === 1 ? "" : "s"} waiting to sync` : "All changes saved to your account"}</span>
        {s.lastSyncAt && <span className="text-xs text-mute">Last synced {new Date(s.lastSyncAt).toLocaleString()}</span>}
        <button onClick={() => sync()} disabled={!s.online || s.syncing} className="mt-1 h-10 self-start rounded-xl bg-bg px-4 font-bold disabled:opacity-40">
          {s.syncing ? "Syncing…" : "Sync now"}
        </button>
      </section>

      <button
        onClick={async () => {
          if (pending && !confirm(`${pending} change${pending === 1 ? " hasn't" : "s haven't"} synced yet and will be lost. Sign out anyway?`)) return;
          await authClient.signOut().catch(() => {});
          await signOutLocal();
          router.replace("/sign-in");
        }}
        className="h-12 rounded-2xl border border-line font-bold text-warn"
      >
        Sign out
      </button>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-sm">{label}</span>
      {children}
    </div>
  );
}
