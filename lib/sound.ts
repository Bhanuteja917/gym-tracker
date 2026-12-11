// A short beep for the end of a rest. Browsers only allow audio after a tap,
// so primeAudio() runs on the Log button and beep() later reuses the context.

let ctx: AudioContext | null = null;

export function primeAudio() {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
  } catch {
    // No Web Audio: the vibration still fires.
  }
}

export function beep(times = 2) {
  if (!ctx) return;
  const start = ctx.currentTime;
  for (let i = 0; i < times; i++) {
    const t = start + i * 0.22;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.18);
  }
}
