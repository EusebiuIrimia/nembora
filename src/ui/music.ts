/**
 * Sottofondo lo-fi composto dal codice: piano elettrico, contrabbasso, batteria leggera e fruscio.
 * Quando qualcuno è vicino alla vittoria la tensione sale: più veloce, più ritmo, armonia più scura.
 */
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);
type Bar = [bass: number, chord: number[]];

/** Tre sezioni calme che si alternano, in note MIDI. */
const CALM: Bar[][] = [
  [[38, [53, 57, 60, 64]], [43, [53, 57, 59, 64]], [36, [52, 55, 59, 62]], [45, [52, 55, 60, 64]]],
  [[41, [57, 60, 64, 67]], [40, [55, 59, 62, 66]], [39, [55, 58, 62, 65]], [38, [53, 57, 60, 64]]],
  [[45, [55, 60, 64, 71]], [38, [57, 60, 65, 69]], [43, [59, 62, 65, 69]], [36, [55, 59, 64, 67]]],
];
/** Il giro della volata finale. */
const TENSE: Bar[] = [[45, [57, 60, 64, 71]], [41, [57, 60, 64, 69]], [38, [57, 62, 65, 69]], [40, [56, 62, 65, 71]]];
/** Disegni ritmici della melodia, in sedicesimi su due battute. */
const RHYTHMS = [[0, 3, 6, 10, 16, 22], [2, 4, 8, 11, 18, 20, 24], [0, 6, 8, 14, 20, 26], [4, 7, 10, 12, 22, 24]];

export class Music {
  private out: GainNode;
  private tone: BiquadFilterNode;
  private pad: GainNode;
  private room: ConvolverNode;
  private noise: AudioBuffer;
  private motif: [step: number, degree: number][] = [];
  private tension = 0;
  private wanted = 0;
  private n = 0;

  constructor(private ctx: BaseAudioContext) {
    const c = ctx;
    this.out = c.createGain(); this.out.gain.value = 0;
    this.tone = c.createBiquadFilter(); this.tone.type = 'lowpass'; this.tone.frequency.value = 2600; this.tone.Q.value = 0.3;
    const glue = c.createDynamicsCompressor();
    glue.threshold.value = -18; glue.ratio.value = 3; glue.attack.value = 0.01; glue.release.value = 0.2;
    this.tone.connect(glue).connect(this.out).connect(c.destination);
    // Il tappeto si abbassa a ogni colpo di cassa: è il respiro tipico del genere.
    this.pad = c.createGain(); this.pad.connect(this.tone);

    const len = Math.floor(c.sampleRate * 1.8), wet = c.createBuffer(2, len, c.sampleRate);
    for (const ch of [0, 1]) { const d = wet.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3.2; }
    this.room = c.createConvolver(); this.room.buffer = wet;
    const amount = c.createGain(); amount.gain.value = 0.2; this.room.connect(amount).connect(this.tone);

    this.noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const vinyl = c.createBuffer(1, c.sampleRate * 7, c.sampleRate), v = vinyl.getChannelData(0);
    for (let i = 0; i < v.length; i++) v[i] = (Math.random() * 2 - 1) * 0.003;
    for (let k = 0; k < 30; k++) {
      const at = Math.floor(Math.random() * (v.length - 60)), g = 0.02 + Math.random() * 0.05;
      for (let i = 0; i < 40; i++) v[at + i] += (Math.random() * 2 - 1) * g * Math.exp(-i / 8);
    }
    const s = c.createBufferSource(); s.buffer = vinyl; s.loop = true; s.connect(this.out); s.start();
  }

  setVolume(v: number, now = this.ctx.currentTime) {
    this.out.gain.cancelScheduledValues(now);
    this.out.gain.setTargetAtTime(v, now, 0.4);
  }
  /** 0 = calma, 0,6 = qualcuno è vicino, 1 = manca pochissimo. Il cambio avviene a inizio battuta. */
  setTension(x: number) { this.wanted = x; }

  private env(at: number, peak: number, attack: number, len: number, to: AudioNode = this.tone) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(peak, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    g.connect(to);
    return g;
  }
  private osc(f: number, at: number, len: number, type: OscillatorType, to: AudioNode | AudioParam, detune = 0) {
    const o = this.ctx.createOscillator();
    o.type = type; o.frequency.value = f;
    // Leggera deriva di intonazione, come un nastro consumato.
    o.detune.setValueAtTime(detune - 4, at); o.detune.linearRampToValueAtTime(detune + 4, at + len);
    if (to instanceof AudioNode) o.connect(to); else o.connect(to);
    o.start(at); o.stop(at + len + 0.05);
    return o;
  }
  private hiss(at: number, len: number, peak: number, freq: number, type: BiquadFilterType, pan = 0) {
    const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), p = this.ctx.createStereoPanner();
    s.buffer = this.noise; f.type = type; f.frequency.value = freq; p.pan.value = pan; p.connect(this.tone);
    s.connect(f).connect(this.env(at, peak, 0.002, len, p));
    s.start(at, Math.random() * 2.5, len + 0.05);
  }
  /** Piano elettrico: una modulazione di frequenza che si spegne subito dà l'attacco metallico. */
  private piano(m: number, at: number, len: number, peak: number, pan = 0) {
    const p = this.ctx.createStereoPanner(); p.pan.value = pan; p.connect(this.pad); p.connect(this.room);
    const g = this.env(at, peak, 0.006, len, p), f = hz(m);
    const carrier = this.osc(f, at, len, 'sine', g), depth = this.ctx.createGain();
    depth.gain.setValueAtTime(f * 1.1, at); depth.gain.exponentialRampToValueAtTime(f * 0.04, at + 0.35);
    this.osc(f * 2, at, len, 'sine', depth); depth.connect(carrier.frequency);
  }
  private kick(at: number, peak: number) {
    this.osc(120, at, 0.26, 'sine', this.env(at, peak, 0.003, 0.26)).frequency.exponentialRampToValueAtTime(43, at + 0.11);
    this.pad.gain.setTargetAtTime(0.55, at, 0.01); this.pad.gain.setTargetAtTime(1, at + 0.09, 0.09);
  }

  private newMotif() {
    const r = RHYTHMS[Math.floor(Math.random() * RHYTHMS.length)];
    let d = 2 + Math.floor(Math.random() * 3);
    this.motif = r.map((s) => { d = Math.max(0, Math.min(7, d + [-2, -1, -1, 1, 1, 2][Math.floor(Math.random() * 6)])); return [s, d]; });
  }

  /** Suona il prossimo sedicesimo all'istante `t` e dice quanto dura. */
  next(t: number): number {
    const s = this.n % 16, bar = Math.floor(this.n / 16), x = this.tension;
    if (s === 0) {
      this.tension = this.wanted;
      this.tone.frequency.setTargetAtTime(2600 + this.tension * 3600, t, 0.8);
      if (bar % 8 === 0) this.newMotif();
    }
    const beat = 60 / (74 + x * 26), step = beat / 4, at = t + (s % 2 ? step * 0.2 * (1 - x * 0.7) : 0);
    const [bass, chord] = x ? TENSE[bar % 4] : CALM[Math.floor(bar / 8) % 3][bar % 4];
    const rest = !x && bar % 24 < 2, fill = bar % 8 === 7;

    // Armonia
    if (s === 0 || (s === 10 && bar % 2 === 1)) chord.forEach((m, i) => this.piano(m, at + i * 0.016, step * (s ? 5 : 13), s ? 0.05 : 0.085, (i - 1.5) * 0.25));
    if (s === 0) for (const m of chord.slice(1)) for (const k of [-7, 7]) this.osc(hz(m + (x ? 12 : 0)), at, step * 16, 'triangle', this.env(at, 0.011 + x * 0.007, step * 5, step * 17, this.pad), k);

    // Basso: rilassato nella calma, a ottavi nella volata
    const walk = x ? s % 2 === 0 : s === 0 || s === 7 || s === 10;
    if (walk) {
      const m = bass + (x ? (s % 8 === 6 ? 12 : 0) : s === 10 ? 7 : 0), long = step * (x ? 1.8 : 4.5);
      const g = this.env(at, x ? 0.22 : 0.27, 0.012, long);
      this.osc(hz(m), at, long, 'sine', g); this.osc(hz(m), at, long, 'triangle', this.env(at, 0.06, 0.01, long * 0.6));
    }

    // Batteria
    if (!rest) {
      if (x ? s % 4 === 0 : s === 0 || s === 9 || (s === 6 && bar % 2 === 1)) this.kick(at, x ? 0.42 : 0.46);
      if (s === 4 || s === 12) { this.hiss(at + 0.01, 0.16, 0.17, 1700, 'bandpass'); this.osc(185, at + 0.01, 0.1, 'triangle', this.env(at + 0.01, 0.1, 0.002, 0.1)); }
      if (fill && s > 12) this.hiss(at, 0.09, 0.09, 1500, 'bandpass', 0.2);
      if (s % 2 === 0 || x > 0) this.hiss(at, s % 4 === 2 ? 0.07 : 0.035, s % 4 === 2 ? 0.07 : 0.04, 7200, 'highpass', s % 4 ? 0.25 : -0.2);
    }

    // Melodia: un motivo di due battute, ripreso con una piccola variante
    if (!rest && bar % 8 < 6) for (const [when, deg] of this.motif) if (when === this.n % 32) {
      const alt = bar % 4 >= 2 && when > 16 ? 1 : 0, scale = [0, 1, 2, 3].flatMap((o) => (o < 2 ? chord.map((m) => m + 12 * (o + 1)) : []));
      this.piano(scale[Math.min(scale.length - 1, deg + alt)], at, step * 5, 0.07, 0.3);
    }
    // Arpeggio incalzante, sempre più fitto
    if (x && (x >= 1 || s % 2 === 0)) {
      const m = chord[[0, 2, 1, 3, 2, 1, 3, 2][(x >= 1 ? s : s / 2) % 8]] + 12;
      this.osc(hz(m), at, step * 1.3, 'sawtooth', this.env(at, 0.028 + (s % 4 === 0 ? 0.012 : 0), 0.004, step * 1.3, this.room));
      this.osc(hz(m), at, step * 1.3, 'triangle', this.env(at, 0.045, 0.004, step * 1.3));
    }
    this.n++;
    return step;
  }
}

let music: Music | null = null, tension = 0;
export function setTension(x: number) { tension = x; music?.setTension(x); }
/** Accoda le note con anticipo: nelle schede in secondo piano i timer scattano solo ogni secondo. */
export function playMusic(ctx: AudioContext, volume: number) {
  if (!music) {
    if (!volume) return;
    const m = (music = new Music(ctx));
    m.setTension(tension);
    let t = ctx.currentTime + 0.2;
    setInterval(() => {
      if (ctx.state !== 'running') return;
      if (t < ctx.currentTime) t = ctx.currentTime + 0.1;
      while (t < ctx.currentTime + 1.6) t += m.next(t);
    }, 300);
  }
  music.setVolume(volume);
}
