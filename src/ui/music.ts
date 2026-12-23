/**
 * Sottofondo lo-fi composto dal codice: accordi morbidi, basso, batteria leggera e fruscio.
 * La melodia viene improvvisata a ogni giro, quindi non si ripete mai uguale.
 */
const BPM = 72, STEP = 60 / BPM / 4, SWING = STEP * 0.22;
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);

/** Due giri di quattro battute, in note MIDI: basso e voci dell'accordo. */
const PARTS: [number, number[]][][] = [
  [[41, [57, 60, 64, 67]], [40, [55, 59, 62, 66]], [38, [53, 57, 60, 64]], [43, [53, 57, 59, 64]]],
  [[36, [52, 55, 59, 62]], [45, [55, 60, 64, 67]], [41, [57, 60, 64, 69]], [43, [57, 60, 62, 65]]],
];
const SCALE = [72, 74, 76, 79, 81, 84];

export class Music {
  private out: GainNode;
  private tape: BiquadFilterNode;
  private noise: AudioBuffer;
  private note = 2;

  constructor(private ctx: BaseAudioContext) {
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.tape = ctx.createBiquadFilter();
    this.tape.type = 'lowpass'; this.tape.frequency.value = 2300; this.tape.Q.value = 0.4;
    const soft = ctx.createDynamicsCompressor();
    soft.threshold.value = -20; soft.ratio.value = 3;
    this.tape.connect(soft).connect(this.out).connect(ctx.destination);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // Fruscio di vinile: soffio lieve più qualche scricchiolio.
    const vinyl = ctx.createBuffer(1, ctx.sampleRate * 6, ctx.sampleRate), v = vinyl.getChannelData(0);
    for (let i = 0; i < v.length; i++) v[i] = (Math.random() * 2 - 1) * 0.004;
    for (let k = 0; k < 42; k++) {
      const at = Math.floor(Math.random() * (v.length - 60)), g = 0.03 + Math.random() * 0.07;
      for (let i = 0; i < 40; i++) v[at + i] += (Math.random() * 2 - 1) * g * Math.exp(-i / 9);
    }
    const s = ctx.createBufferSource();
    s.buffer = vinyl; s.loop = true; s.connect(this.out); s.start();
  }

  setVolume(v: number, now = this.ctx.currentTime) {
    this.out.gain.cancelScheduledValues(now);
    this.out.gain.setTargetAtTime(v, now, 0.4);
  }

  private env(at: number, peak: number, attack: number, len: number) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(peak, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    g.connect(this.tape);
    return g;
  }
  private osc(f: number, at: number, len: number, type: OscillatorType, to: AudioNode, detune = 0) {
    const o = this.ctx.createOscillator();
    o.type = type; o.frequency.value = f;
    // Leggera deriva di intonazione, come un nastro consumato.
    o.detune.setValueAtTime(detune - 5, at); o.detune.linearRampToValueAtTime(detune + 5, at + len);
    o.connect(to); o.start(at); o.stop(at + len + 0.05);
    return o;
  }
  private hiss(at: number, len: number, peak: number, freq: number, type: BiquadFilterType) {
    const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter();
    s.buffer = this.noise; f.type = type; f.frequency.value = freq;
    s.connect(f).connect(this.env(at, peak, 0.003, len));
    s.start(at, Math.random() * 3, len + 0.05);
  }
  private keys(m: number, at: number, len: number, peak: number) {
    const g = this.env(at, peak, 0.02, len);
    this.osc(hz(m), at, len, 'sine', g); this.osc(hz(m), at, len, 'triangle', g, 6);
    this.osc(hz(m + 12), at, len * 0.4, 'sine', this.env(at, peak * 0.25, 0.005, len * 0.4));
  }

  /** Suona il sedicesimo numero `n` all'istante `t`. */
  step(n: number, t: number) {
    const s = n % 16, bar = Math.floor(n / 16), at = t + (s % 2 ? SWING : 0);
    const part = PARTS[Math.floor(bar / 8) % 2], [bass, chord] = part[bar % 4], quiet = bar % 16 < 2;
    if (s === 0) chord.forEach((m, i) => this.keys(m, at + i * 0.018, STEP * 14, 0.075));
    if (s === 10 && bar % 2) chord.slice(1).forEach((m) => this.keys(m, at, STEP * 5, 0.045));
    if (s === 0 || s === 7 || (s === 11 && bar % 2 === 0)) this.osc(hz(bass), at, STEP * 5, 'sine', this.env(at, 0.26, 0.02, STEP * 5));
    if (!quiet) {
      if (s === 0 || s === 9) this.osc(105, at, 0.24, 'sine', this.env(at, 0.42, 0.004, 0.24)).frequency.exponentialRampToValueAtTime(42, at + 0.12);
      if (s === 4 || s === 12) this.hiss(at + 0.012, 0.17, 0.13, 1500, 'bandpass');
      if (s % 2 === 0) this.hiss(at, 0.045, s % 4 ? 0.075 : 0.045, 6500, 'highpass');
      const sing = bar % 4 !== 3 && [0, 3, 6, 8, 11, 14].includes(s) && Math.random() < 0.34;
      if (sing) {
        this.note = Math.max(0, Math.min(SCALE.length - 1, this.note + Math.floor(Math.random() * 5) - 2));
        this.keys(SCALE[this.note], at, STEP * 6, 0.05);
      }
    }
  }
}
export const stepTime = (n: number) => n * STEP;

let music: Music | null = null;
/** Accoda le note con anticipo: nelle schede in secondo piano i timer scattano solo ogni secondo. */
export function playMusic(ctx: AudioContext, volume: number) {
  if (!music) {
    if (!volume) return;
    const m = (music = new Music(ctx));
    let n = 0, t0 = ctx.currentTime + 0.2;
    setInterval(() => {
      if (ctx.state !== 'running') return;
      if (t0 + stepTime(n) < ctx.currentTime) t0 = ctx.currentTime + 0.1 - stepTime(n);
      while (t0 + stepTime(n) < ctx.currentTime + 2) { m.step(n, t0 + stepTime(n)); n++; }
    }, 400);
  }
  music.setVolume(volume);
}
