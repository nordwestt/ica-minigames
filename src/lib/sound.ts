import { settings } from "./app.svelte.ts";

/** Tiny synthesized bleeps (no audio files). Silent when the "sounds" setting is off. */
let ac: AudioContext | null = null;

function tone(freq: number, at: number, dur: number, type: OscillatorType = "triangle", vol = 0.12, slideTo?: number): void {
  const a = ac!;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, a.currentTime + at);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, a.currentTime + at + dur);
  g.gain.setValueAtTime(0.0001, a.currentTime + at);
  g.gain.exponentialRampToValueAtTime(vol, a.currentTime + at + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + at + dur);
  o.connect(g).connect(a.destination);
  o.start(a.currentTime + at);
  o.stop(a.currentTime + at + dur + 0.05);
}

export type Sfx = "good" | "bad" | "tick" | "pop" | "win" | "lose" | "whoosh";

export function sfx(kind: Sfx): void {
  try {
    if (!settings().sounds) return;
    ac ??= new AudioContext();
    if (ac.state === "suspended") void ac.resume();
    switch (kind) {
      case "good": tone(660, 0, 0.12); tone(990, 0.09, 0.18); break;
      case "bad": tone(220, 0, 0.28, "sawtooth", 0.06, 120); break;
      case "tick": tone(1200, 0, 0.04, "square", 0.03); break;
      case "pop": tone(500, 0, 0.08, "sine", 0.12, 900); break;
      case "whoosh": tone(300, 0, 0.18, "sine", 0.05, 1400); break;
      case "win": [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.22)); break;
      case "lose": [392, 330, 262].forEach((f, i) => tone(f, i * 0.16, 0.3, "triangle", 0.09)); break;
    }
  } catch { /* audio not available: stay quiet */ }
}
