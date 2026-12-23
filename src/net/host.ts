import { DEFAULT_SETTINGS, type Action, type Game, type Settings } from '../game/types';
import { apply, newGame, publicBoard, RuleError, viewFor, waitingFor } from '../game/engine';
import { botAction, noteOffer, resetBotMemory } from '../game/bot';
import { MAX_PLAYERS, REACTIONS, type Lobby, type Seat, type ToClient, type ToHost } from './protocol';

/** Un collegamento verso un giocatore: locale per chi ospita, WebRTC per gli altri. */
export interface Link { send(m: ToClient): void; close(): void }
interface HostSeat extends Seat { token: string; link: Link | null; seen: number; sentBoard: string; reacted?: number }
export interface Saved { code: string; seats: (Seat & { token: string })[]; settings: Settings; game: Game | null; gameId: number; order: string[] }

const BOT_NAMES = ['Brina', 'Corvo', 'Dalia', 'Ermes', 'Fosca', 'Gelso', 'Iride', 'Lampo', 'Mirto', 'Onda'];
const AWAY_MS = 20000;
const cleanName = (n: unknown) => String(n ?? '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'Ospite';

/** Completa le partite salvate da versioni precedenti del gioco. */
const upgrade = (g: Game): Game => {
  const zero = () => g.players.map(() => 0);
  return {
    ...g, boats: g.boats ?? g.bridges.map(() => false), hidden: g.hidden ?? [], stats: g.stats ?? { rolls: Array(13).fill(0), made: zero(), lost: zero(), trades: zero() },
    settings: { ...DEFAULT_SETTINGS, ...g.settings }, players: g.players.map((p) => ({ ...p, found: p.found ?? 0 })),
    trades: g.trades.map((t) => ({ ...t, auto: t.auto ?? [] })),
  };
};

/** Una partita vera vive solo qui, nel browser di chi ospita: gli altri mandano richieste. */
export class Host {
  seats: HostSeat[] = [];
  settings: Settings = { ...DEFAULT_SETTINGS };
  game: Game | null = null;
  gameId = 0;
  /** order[i] = id del posto che gioca come giocatore i. */
  order: string[] = [];
  private deadline = 0;
  private chat: Extract<ToClient, { t: 'chat' }>[] = [];
  private turnKey = '';
  private offerAt = new Map<number, number>();
  private botAt = 0;
  private timer: ReturnType<typeof setInterval>;

  constructor(readonly code: string, private onSave: (s: Saved) => void, saved?: Saved) {
    if (saved) {
      this.settings = { ...DEFAULT_SETTINGS, ...saved.settings }; this.game = saved.game && upgrade(saved.game); this.gameId = saved.gameId; this.order = saved.order;
      this.seats = saved.seats.map((s) => ({ ...s, online: s.bot, link: null, seen: Date.now(), sentBoard: '' }));
    }
    resetBotMemory();
    this.timer = setInterval(() => this.tick(), 250);
  }
  stop() { clearInterval(this.timer); this.seats.forEach((s) => s.link?.close()); }

  // ---------- Posti ----------
  private freeColor() { let c = 0; while (this.seats.some((s) => s.color === c)) c++; return c; }

  join(link: Link, token: string, name: string, host = false): string | null {
    if (typeof token !== 'string' || token.length < 8 || token.length > 64) { link.close(); return null; }
    let s = this.seats.find((x) => x.token === token && !x.bot);
    if (s) {
      if (s.link && s.link !== link) { s.link.send({ t: 'refused', text: 'Hai aperto la partita in un’altra scheda.' }); s.link.close(); }
    } else {
      if (this.game && this.game.phase !== 'over') { link.send({ t: 'refused', text: 'La partita è già iniziata.' }); return null; }
      if (this.seats.length >= MAX_PLAYERS) { link.send({ t: 'refused', text: 'La stanza è piena.' }); return null; }
      s = { id: crypto.randomUUID().slice(0, 8), token, name: cleanName(name), color: this.freeColor(), bot: false, online: true, host, link, seen: 0, sentBoard: '' };
      this.seats.push(s);
    }
    s.link = link; s.online = true; s.seen = Date.now(); s.sentBoard = '';
    this.broadcast();
    for (const c of this.chat) link.send(c);
    return s.id;
  }
  left(id: string, link: Link) {
    const s = this.seats.find((x) => x.id === id);
    if (!s || s.link !== link) return;
    s.link = null; s.online = false; s.seen = Date.now();
    if (!this.game) this.seats = this.seats.filter((x) => x !== s);
    this.broadcast();
  }
  addBot() {
    if (this.playing || this.seats.length >= MAX_PLAYERS) return;
    const name = BOT_NAMES.find((n) => !this.seats.some((s) => s.name === n))!;
    this.seats.push({ id: crypto.randomUUID().slice(0, 8), token: '', name, color: this.freeColor(), bot: true, online: true, host: false, link: null, seen: 0, sentBoard: '' });
    this.broadcast();
  }
  remove(id: string) {
    const s = this.seats.find((x) => x.id === id);
    if (!s || s.host || this.playing) return;
    s.link?.send({ t: 'refused', text: 'Chi ospita ti ha tolto dalla stanza.' });
    s.link?.close();
    this.seats = this.seats.filter((x) => x !== s);
    this.broadcast();
  }
  get playing() { return !!this.game && this.game.phase !== 'over'; }

  setSettings(s: Settings) {
    this.settings = s;
    if (this.playing) this.game = { ...this.game!, nextSettings: { ...s, objectives: this.game!.settings.objectives, world: this.game!.settings.world, map: this.game!.settings.map, sea: this.game!.settings.sea } };
    this.broadcast();
  }
  start() {
    if (this.playing || this.seats.length < 2) return;
    this.seats = this.seats.filter((s) => s.bot || s.link);
    if (this.seats.length < 2) return this.broadcast();
    // Il nome fa da segnaposto per ritrovare chi gioca dopo il sorteggio dell'ordine.
    const g = newGame({ players: this.seats.map((s) => ({ name: s.id, color: s.color, bot: s.bot })), settings: { ...this.settings }, seed: crypto.getRandomValues(new Int32Array(1))[0] });
    this.order = g.players.map((p) => p.name);
    g.players.forEach((p) => (p.name = this.seats.find((s) => s.id === p.name)!.name));
    this.game = g; this.gameId++; this.turnKey = ''; this.offerAt.clear();
    resetBotMemory();
    this.broadcast();
  }
  backToRoom() {
    if (this.playing) return;
    this.game = null; this.order = [];
    this.seats = this.seats.filter((s) => s.bot || s.link);
    this.broadcast();
  }

  // ---------- Messaggi ----------
  receive(id: string, m: ToHost) {
    const s = this.seats.find((x) => x.id === id);
    if (!s || !m || typeof m !== 'object') return;
    s.seen = Date.now();
    if (m.t === 'ping') s.link?.send({ t: 'pong' });
    else if (m.t === 'profile' && !this.playing) {
      s.name = cleanName(m.name);
      if (Number.isInteger(m.color) && m.color >= 0 && m.color < MAX_PLAYERS && !this.seats.some((x) => x.color === m.color)) s.color = m.color;
      this.broadcast();
    } else if (m.t === 'chat') {
      const text = String(m.text ?? '').trim().slice(0, 200);
      if (!text) return;
      const line = { t: 'chat' as const, id: Date.now() + Math.random(), from: s.name, color: s.color, text };
      this.chat = [...this.chat.slice(-49), line];
      for (const x of this.seats) x.link?.send(line);
    } else if (m.t === 'react') {
      if (!Number.isInteger(m.e) || !REACTIONS[m.e] || Date.now() - (s.reacted ?? 0) < 600) return;
      s.reacted = Date.now();
      for (const x of this.seats) x.link?.send({ t: 'react', seat: id, e: m.e });
    } else if (m.t === 'act' && this.game) {
      const p = this.order.indexOf(id);
      if (p < 0) return;
      try { this.act(p, m.a); this.broadcast(); } catch (e) {
        // Dalla rete può arrivare di tutto: una mossa malformata non deve fermare la partita.
        s.link?.send({ t: 'error', text: e instanceof RuleError ? e.message : 'Mossa non valida.' });
      }
    }
  }
  private act(p: number, a: Action) {
    this.game = apply(this.game!, p, a);
    if (a.t === 'offer') this.offerAt.set(this.game.trades.at(-1)!.id, Date.now());
  }

  // ---------- Orologio, bot e assenti ----------
  private isAway(p: number) {
    const s = this.seats.find((x) => x.id === this.order[p]);
    return !s || (!s.bot && !s.link && Date.now() - s.seen > AWAY_MS);
  }
  tick() {
    const now = Date.now();
    for (const s of this.seats) if (s.link && !s.host && now - s.seen > 25000) { const l = s.link; this.left(s.id, l); l.close(); }
    const g = this.game;
    if (!g || g.phase === 'over') return;

    const key = [this.gameId, g.round, g.phase, g.setupStep, g.phase === 'main' && g.simultaneous ? '' : g.current].join();
    if (key !== this.turnKey) {
      this.turnKey = key;
      const secs = g.settings.timer && (g.phase === 'main' ? g.settings.timer : g.phase === 'roll' ? 15 : Math.max(30, g.settings.timer / 2));
      this.deadline = secs ? now + secs * 1000 : 0;
      this.botAt = now + 700;
      this.broadcast();
      return;
    }
    if (this.deadline && now > this.deadline) return this.timeUp();
    if (now < this.botAt) return;

    // Una mossa automatica per volta, a ritmo leggibile.
    const start = Math.floor(Math.random() * g.players.length);
    for (let i = 0; i < g.players.length; i++) {
      const p = (start + i) % g.players.length;
      if (!g.players[p].bot && !this.isAway(p)) continue;
      const mine = g.trades.find((t) => t.from === p);
      let a = botAction(g, p);
      if (!a && mine && now - (this.offerAt.get(mine.id) ?? 0) > 9000) a = { t: 'cancel', id: mine.id };
      if (!a) continue;
      this.auto(p, a);
      this.botAt = now + (a.t === 'answer' ? 250 : a.t === 'end' ? 300 : g.simultaneous ? 450 : 900);
      this.broadcast();
      return;
    }
  }
  private auto(p: number, a: Action) {
    if (a.t === 'offer') noteOffer(this.game!, p);
    try { this.act(p, a); } catch (e) {
      console.warn('Mossa automatica rifiutata', a, e);
      if (this.game!.phase === 'main') this.act(p, { t: 'end' });
    }
  }
  /** Tempo scaduto: si chiude il turno, oppure si fa la mossa obbligata al posto di chi manca. */
  private timeUp() {
    for (const p of waitingFor(this.game!)) {
      const g = this.game!;
      if (!waitingFor(g).includes(p)) continue;
      const a: Action | null = g.phase === 'main' ? { t: 'end' } : botAction(g, p);
      if (a) this.auto(p, a);
    }
    this.broadcast();
  }

  // ---------- Invio ----------
  private publicSeats(): Seat[] { return this.seats.map(({ id, name, color, bot, online, host }) => ({ id, name, color, bot, online, host })); }
  broadcast() {
    const seats = this.publicSeats(), g = this.game;
    // La mappa si rimanda solo quando cambia, cioè quando si dirada la nebbia.
    const version = g ? `${this.gameId}:${g.hidden.length}` : '', board = g && publicBoard(g);
    const lobby: Lobby = { code: this.code, seats, settings: this.settings, started: !!g };
    const left = this.deadline && g?.phase !== 'over' ? Math.max(0, this.deadline - Date.now()) : null;
    for (const s of this.seats) {
      if (!s.link) continue;
      s.link.send({ t: 'lobby', you: s.id, lobby });
      if (!g) continue;
      s.link.send({ t: 'state', view: viewFor(g, this.order.indexOf(s.id)), seats, order: this.order, gameId: this.gameId, left, board: s.sentBoard === version ? undefined : board! });
      s.sentBoard = version;
    }
    this.onSave({ code: this.code, settings: this.settings, game: g, gameId: this.gameId, order: this.order, seats: this.seats.map((s, i) => ({ ...seats[i], token: s.token })) });
  }
}
