import { playMusic, setTension } from './music';
export { setTension };

/** Suoni sintetizzati al volo: nessun file da scaricare. */
let ctx: AudioContext | null = null;
let volume = 0.5, music = 0;
export const setVolume = (v: number) => (volume = v);
export function setMusic(v: number) { music = v; if (ctx) playMusic(ctx, v); }

function tone(f: number, at: number, len: number, type: OscillatorType = 'sine', gain = 0.2, to = f) {
  if (!ctx) return;
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at;
  o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain * volume, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + len + 0.05);
}
const SOUNDS = {
  dadi: () => [0, 0.07, 0.15, 0.24].forEach((t, i) => tone(230 - i * 22, t, 0.05, 'square', 0.1)),
  costruisci: () => { tone(300, 0, 0.09, 'triangle', 0.3, 200); tone(520, 0.08, 0.18, 'triangle', 0.22); },
  risorse: () => [660, 880].forEach((f, i) => tone(f, i * 0.07, 0.16, 'sine', 0.14)),
  turno: () => [523, 659, 784].forEach((f, i) => tone(f, i * 0.1, 0.28, 'triangle', 0.22)),
  tempesta: () => tone(150, 0, 0.8, 'sawtooth', 0.16, 45),
  scambio: () => [587, 784].forEach((f, i) => tone(f, i * 0.09, 0.2, 'sine', 0.18)),
  vince: () => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.13, 0.5, 'triangle', 0.24)),
};
export function play(k: keyof typeof SOUNDS) {
  if (!volume) return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    if (ctx.state === 'running') SOUNDS[k]();
  } catch { /* audio non disponibile */ }
}
/** I browser permettono l'audio solo dopo un gesto. */
const wake = () => { try { ctx ??= new AudioContext(); void ctx.resume(); playMusic(ctx, music); } catch { /* idem */ } };
for (const e of ['pointerup', 'keydown']) addEventListener(e, wake, { once: true });
