"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { afterSignIn } from "@/lib/store";

export default function SignInPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email")).trim();
    const password = String(f.get("password"));
    const name = String(f.get("name") ?? "").trim();
    setBusy(true);
    setError(null);
    const res =
      mode === "in"
        ? await authClient.signIn.email({ email, password })
        : await authClient.signUp.email({ email, password, name: name || email.split("@")[0] });
    setBusy(false);
    if (res.error) {
      setError(res.error.message ?? "That didn't work. Try again.");
      return;
    }
    await afterSignIn(res.data.user.id);
    router.replace("/");
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-[420px] flex-col justify-center gap-6 px-6 py-10">
      <div className="flex flex-col gap-2">
        <span className="eyebrow text-volt">SetStack</span>
        <h1 className="display text-[40px]">{mode === "in" ? "Back to the rack" : "Make an account"}</h1>
        <p className="text-sm text-mute">Log sets the way you load the bar. Works offline once you&apos;re in.</p>
      </div>
      <form onSubmit={submit} className="flex flex-col gap-3">
        {mode === "up" && (
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Name
            <input name="name" autoComplete="name" className="h-12 rounded-xl bg-card px-3 text-base font-normal outline-none focus:ring-2 focus:ring-volt" />
          </label>
        )}
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Email
          <input name="email" type="email" required autoComplete="email" className="h-12 rounded-xl bg-card px-3 text-base font-normal outline-none focus:ring-2 focus:ring-volt" />
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Password
          <input name="password" type="password" required minLength={8} autoComplete={mode === "in" ? "current-password" : "new-password"} className="h-12 rounded-xl bg-card px-3 text-base font-normal outline-none focus:ring-2 focus:ring-volt" />
        </label>
        {error && (
          <p role="alert" className="text-sm font-semibold text-warn">
            {error}
          </p>
        )}
        <button disabled={busy} className="mt-2 h-14 rounded-2xl bg-volt text-lg font-extrabold text-bg disabled:opacity-60">
          {busy ? "One moment…" : mode === "in" ? "Sign in" : "Create account"}
        </button>
      </form>
      <button onClick={() => setMode(mode === "in" ? "up" : "in")} className="text-sm text-mute underline">
        {mode === "in" ? "New here? Make an account" : "Already have an account? Sign in"}
      </button>
    </main>
  );
}
