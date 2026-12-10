"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth-client";

export function SpikeCheck() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [log, setLog] = useState<string[]>([]);
  const add = (line: string) => setLog((l) => [...l, line]);

  async function call(path: string) {
    const res = await fetch(path, { cache: "no-store" });
    add(`${path} → ${res.status} ${await res.text()}`);
  }

  async function signUp() {
    const { error } = await authClient.signUp.email({ email, password, name: email.split("@")[0] });
    add(error ? `sign up failed: ${error.message}` : "signed up");
  }

  async function signIn() {
    const { error } = await authClient.signIn.email({ email, password });
    add(error ? `sign in failed: ${error.message}` : "signed in");
  }

  async function signOut() {
    await authClient.signOut();
    add("signed out");
  }

  const btn = "rounded-lg px-3 py-2 text-sm font-medium";
  return (
    <section className="flex flex-col gap-3">
      <input className="rounded-lg border border-ink/15 bg-white px-3 py-2" placeholder="email"
        value={email} onChange={(e) => setEmail(e.target.value)} />
      <input className="rounded-lg border border-ink/15 bg-white px-3 py-2" placeholder="password (8+ chars)"
        type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
      <div className="flex flex-wrap gap-2">
        <button className={`${btn} bg-ink text-paper`} onClick={signUp}>Sign up</button>
        <button className={`${btn} bg-ink text-paper`} onClick={signIn}>Sign in</button>
        <button className={`${btn} border border-ink/15`} onClick={signOut}>Sign out</button>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className={`${btn} bg-accent text-white`} onClick={() => call("/api/health")}>GET /api/health (Go)</button>
        <button className={`${btn} bg-accent text-white`} onClick={() => call("/api/me")}>GET /api/me (Go)</button>
      </div>
      <pre className="min-h-24 whitespace-pre-wrap rounded-lg bg-ink p-3 text-xs text-paper">{log.join("\n")}</pre>
    </section>
  );
}
