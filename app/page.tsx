import { SpikeCheck } from "./spike-check";

export default function Home() {
  return (
    <main className="mx-auto flex max-w-md flex-col gap-6 px-5 py-12">
      <header>
        <p className="text-sm text-muted">SetStack rebuild</p>
        <h1 className="text-3xl font-semibold tracking-tight">Go routes spike</h1>
        <p className="mt-2 text-muted">
          Sign up, then ask the Go route who you are. If it answers with your email, Better Auth
          (TypeScript) and the Go API share sessions.
        </p>
      </header>
      <SpikeCheck />
    </main>
  );
}
