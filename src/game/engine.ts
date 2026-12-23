import { CARDS, isRes, OBJECTIVES, RES, type Action, type Bag, type Board, type Card, type Game, type LogEntry, type Objective, type Player, type Res, type Settings, type Trade, type View } from './types';
import { makeBoard } from './board';
import { rand, randInt, shuffle } from './rng';

export class RuleError extends Error {}
const fail = (m: string): never => { throw new RuleError(m); };

export const bag = (b: Partial<Bag> = {}): Bag => ({ ambra: 0, rame: 0, lino: 0, miele: 0, cristallo: 0, ...b });
export const total = (b: Partial<Bag>) => RES.reduce((t, r) => t + (b[r] ?? 0), 0);
export const has = (b: Bag, c: Partial<Bag>) => RES.every((r) => b[r] >= (c[r] ?? 0));

export const COST = {
  ponte: { ambra: 1, lino: 1 },
  nave: { ambra: 1 },
  faro: { ambra: 1, rame: 1, miele: 1 },
  osservatorio: { cristallo: 2, rame: 2 },
  vento: { cristallo: 1, miele: 1 },
} satisfies Record<string, Partial<Bag>>;
export const LIMIT = { ponte: 16, nave: 12, faro: 6, osservatorio: 4 };
export const BREATH_COST = 3, BREATH_MAX = 6;
/** Valore minimo per conquistare un obiettivo, che vale 2 punti. */
export const OBJ_MIN: Record<Objective, number> = { rotta: 5, esploratore: 8, venti: 3, scali: 2, costa: 4, astronomo: 2, navigatore: 2 };

export function newGame(opts: { players: { name: string; color: number; bot: boolean }[]; settings: Settings; seed: number }): Game {
  const s = { rng: opts.seed | 0 }, n = opts.players.length;
  const board = makeBoard(s, n, opts.settings.map, opts.settings.sea);
  const k = Math.ceil(n / 4);
  const amounts: Record<Card, number> = { scirocco: 9, maestrale: 4, levante: 4, zefiro: 4, reliquia: 4 };
  const deck = shuffle(s, CARDS.flatMap((c) => Array<Card>(amounts[c] * k).fill(c)));
  const stock = 20 + Math.max(0, n - 4) * 5;
  const g: Game = {
    board, settings: opts.settings, nextSettings: null, simultaneous: false,
    players: shuffle(s, opts.players.map((p) => p)).map((p, id): Player => ({
      ...p, id, hand: bag(), cards: [], fresh: [], playedCards: 0, cardPlayed: false,
      breath: 0, freeBridges: 0, ready: false, mustDiscard: 0, found: 0,
    })),
    phase: 'setup', current: 0, round: 0, setupStep: 0, setupVertex: -1,
    storm: board.hexes.findIndex((h) => h.terrain === 'vortice'), stormReturn: 'main',
    owner: board.vertices.map(() => -1), level: board.vertices.map(() => 0), bridges: board.edges.map(() => -1),
    boats: board.edges.map(() => false), hidden: [...(board.far ?? [])],
    stats: { rolls: Array(13).fill(0), made: Array(n).fill(0), lost: Array(n).fill(0), trades: Array(n).fill(0) },
    bank: bag(Object.fromEntries(RES.map((r) => [r, stock]))), deck, dice: null,
    objectives: pickObjectives(s, opts.settings).map((id) => ({ id, holder: -1, value: 0 })),
    trades: [], nextId: 1, log: [], winner: -1, rng: s.rng,
  };
  g.simultaneous = isSimultaneous(g);
  return g;
}

/** Modalità classica: tre obiettivi sempre uguali. Nembora: ogni partita ne pesca di diversi. */
function pickObjectives(s: { rng: number }, x: Settings): Objective[] {
  const base: Objective[] = x.world === 'classica' ? ['rotta', 'costa', 'astronomo'] : shuffle(s, OBJECTIVES.filter((o) => o !== 'navigatore')).slice(0, x.objectives);
  return x.sea ? [...base, 'navigatore'] : base;
}

const isSimultaneous = (g: Game) =>
  g.settings.turnMode === 'simultanei' || (g.settings.turnMode === 'auto' && g.players.length > 6);

const log = (g: Game, e: Omit<LogEntry, 'id'>) => {
  g.log.push({ id: g.nextId++, ...e });
  if (g.log.length > 80) g.log.shift();
};

// ---------- Regole di posizionamento ----------
type Net = Pick<Game, 'owner' | 'bridges' | 'level' | 'boats' | 'hidden'>;
/** Terra già visibile: né mare né nebbia. */
export const isLand = (b: Board, g: Pick<Game, 'hidden'>, h: number) => b.hexes[h].terrain !== 'mare' && b.hexes[h].terrain !== 'ignota' && !g.hidden.includes(h);
export const landCount = (b: Board, g: Pick<Game, 'hidden'>, v: number) => b.vertices[v].hexes.filter((h) => isLand(b, g, h)).length;
const farEnough = (b: Board, g: Net, v: number) => g.owner[v] < 0 && landCount(b, g, v) > 0 && b.vertices[v].adj.every((a) => g.owner[a] < 0);

/** Cosa si può posare su un lato: un ponte se tocca terra, una nave se è mare aperto, nulla dentro la nebbia. */
export function linkKind(b: Board, g: Pick<Game, 'hidden'>, e: number): 'ponte' | 'nave' | null {
  const hs = b.edges[e].hexes;
  return hs.some((h) => isLand(b, g, h)) ? 'ponte' : hs.some((h) => b.hexes[h].terrain === 'mare') ? 'nave' : null;
}

export function legalFari(b: Board, g: Net, p: number, setup = false): number[] {
  return b.vertices.map((_, v) => v).filter((v) => farEnough(b, g, v) && (setup || b.vertices[v].edges.some((e) => g.bridges[e] === p)));
}
export function legalLinks(b: Board, g: Net, p: number, kind?: 'ponte' | 'nave', fromVertex = -1): number[] {
  return b.edges.map((_, e) => e).filter((e) => {
    if (g.bridges[e] >= 0) return false;
    const { a, b: c } = b.edges[e];
    if (fromVertex >= 0 ? a !== fromVertex && c !== fromVertex
      // Un collegamento non può passare oltre un edificio altrui.
      : ![a, c].some((v) => g.owner[v] === p || (g.owner[v] < 0 && b.vertices[v].edges.some((o) => g.bridges[o] === p)))) return false;
    const k = linkKind(b, g, e);
    return k !== null && (!kind || k === kind);
  });
}
export const legalOsservatori = (g: Net, p: number) => g.owner.map((_, v) => v).filter((v) => g.owner[v] === p && g.level[v] === 1);

export function used(g: Net, p: number) {
  let faro = 0, osservatorio = 0;
  g.owner.forEach((o, v) => { if (o === p) g.level[v] === 2 ? osservatorio++ : faro++; });
  return { faro, osservatorio, ponte: g.bridges.filter((x, e) => x === p && !g.boats[e]).length, nave: g.bridges.filter((x, e) => x === p && g.boats[e]).length };
}

export function rate(b: Board, g: Net, p: number, r: Res): number {
  let best = 4;
  g.owner.forEach((o, v) => {
    const d = b.vertices[v].dock;
    if (o === p && d >= 0) best = Math.min(best, b.docks[d].res === r ? 2 : b.docks[d].res === null ? 3 : 4);
  });
  return best;
}

export function stormVictims(b: Board, g: Net, hex: number, p: number): number[] {
  return [...new Set(b.hexes[hex].v.map((v) => g.owner[v]))].filter((o) => o >= 0 && o !== p);
}

// ---------- Punteggio ----------
function longestRoute(g: Game, p: number): number {
  const { vertices, edges } = g.board, usedE = new Set<number>();
  const walk = (v: number): number => {
    if (g.owner[v] >= 0 && g.owner[v] !== p && usedE.size) return 0;
    let best = 0;
    for (const e of vertices[v].edges) {
      if (g.bridges[e] !== p || usedE.has(e)) continue;
      usedE.add(e);
      best = Math.max(best, 1 + walk(edges[e].a === v ? edges[e].b : edges[e].a));
      usedE.delete(e);
    }
    return best;
  };
  const ends = new Set(edges.flatMap((e, i) => (g.bridges[i] === p ? [e.a, e.b] : [])));
  return Math.max(0, ...[...ends].map(walk));
}

export function objectiveValue(g: Game, p: number, o: Objective): number {
  const mine = g.owner.flatMap((w, v) => (w === p ? [v] : []));
  switch (o) {
    case 'rotta': return longestRoute(g, p);
    case 'esploratore': return new Set(mine.flatMap((v) => g.board.vertices[v].hexes).filter((h) => isLand(g.board, g, h))).size;
    case 'venti': return g.players[p].playedCards;
    case 'scali': return new Set(mine.map((v) => g.board.vertices[v].dock).filter((d) => d >= 0)).size;
    case 'costa': return mine.filter((v) => landCount(g.board, g, v) < 3).length;
    case 'navigatore': return g.players[p].found;
    case 'astronomo': return mine.filter((v) => g.level[v] === 2).length;
  }
}

function refreshObjectives(g: Game) {
  for (const o of g.objectives) {
    const vals = g.players.map((p) => objectiveValue(g, p.id, o.id)), top = Math.max(...vals);
    const before = o.holder;
    // Chi lo detiene lo perde solo se viene superato, non se viene raggiunto.
    if (top < OBJ_MIN[o.id]) o.holder = -1;
    else if (o.holder < 0 || vals[o.holder] < top) {
      const best = vals.flatMap((v, i) => (v === top ? [i] : []));
      o.holder = best.length === 1 ? best[0] : -1;
    }
    o.value = o.holder >= 0 ? vals[o.holder] : 0;
    if (o.holder !== before && o.holder >= 0) log(g, { k: 'obiettivo', p: o.holder, obj: o.id });
  }
}

export function points(g: Game, p: number, hidden = true): number {
  let t = 0;
  g.owner.forEach((o, v) => { if (o === p) t += g.level[v]; });
  t += g.objectives.filter((o) => o.holder === p).length * 2;
  if (hidden) t += [...g.players[p].cards, ...g.players[p].fresh].filter((c) => c === 'reliquia').length;
  return t;
}

// ---------- Risorse ----------
function move(from: Bag, to: Bag, b: Partial<Bag>) {
  for (const r of RES) { from[r] -= b[r] ?? 0; to[r] += b[r] ?? 0; }
}
function pay(g: Game, p: Player, c: Partial<Bag>) {
  if (!has(p.hand, c)) fail('Non hai abbastanza risorse.');
  move(p.hand, g.bank, c);
}
function take(g: Game, p: Player, want: Partial<Bag>): Bag {
  const got = bag();
  for (const r of RES) got[r] = Math.min(want[r] ?? 0, g.bank[r]);
  move(g.bank, p.hand, got);
  return got;
}
/** Le azioni arrivano anche dalla rete: ogni quantità va controllata. */
function cleanBag(b: unknown): Bag {
  const out = bag();
  for (const r of RES) {
    const n = (b as Bag | null)?.[r] ?? 0;
    if (!Number.isInteger(n) || n < 0 || n > 99) fail('Quantità non valida.');
    out[r] = n;
  }
  return out;
}
const cleanRes = (r: unknown): Res => (RES.includes(r as Res) ? (r as Res) : fail('Risorsa non valida.'));

/** Le isole lontane sono ricche: ogni edificio vi raccoglie una risorsa in più. */
export const richness = (b: Board, h: number) => (b.far?.includes(h) ? 1 : 0);

function produce(g: Game, sum: number) {
  const want = g.players.map(() => bag());
  g.board.hexes.forEach((h, i) => {
    if (h.num !== sum || i === g.storm || !isRes(h.terrain) || g.hidden.includes(i)) return;
    for (const v of h.v) if (g.owner[v] >= 0) want[g.owner[v]][h.terrain] += g.level[v] + richness(g.board, i);
  });
  // Se il deposito non basta per tutti, si parte da chi ha tirato.
  for (let i = 0; i < g.players.length; i++) {
    const p = g.players[(g.current + i) % g.players.length], got = take(g, p, want[p.id]);
    g.stats.made[p.id] += total(got);
    if (total(got)) log(g, { k: 'produce', p: p.id, bag: got });
    else p.breath = Math.min(BREATH_MAX, p.breath + 1);
  }
}

// ---------- Andamento dei turni ----------
export const canAct = (g: Pick<Game, 'phase' | 'simultaneous' | 'current'>, p: { id: number; ready: boolean }) =>
  g.phase === 'main' && (g.simultaneous ? !p.ready : p.id === g.current);

/** Chi deve muovere adesso perché la partita vada avanti. */
export function waitingFor(g: Game): number[] {
  if (g.phase === 'over') return [];
  if (g.phase === 'discard') return g.players.filter((p) => p.mustDiscard > 0).map((p) => p.id);
  if (g.phase === 'main' && g.simultaneous) return g.players.filter((p) => !p.ready).map((p) => p.id);
  return [g.current];
}

function checkWin(g: Game, p: number) {
  if (points(g, p) >= g.settings.target) win(g, p);
}
function win(g: Game, p: number) {
  g.phase = 'over'; g.winner = p; g.trades = [];
  log(g, { k: 'vince', p, n: points(g, p) });
}

function nextTurn(g: Game) {
  if (g.simultaneous) {
    // Nei turni simultanei si decide a fine giro: vince il più alto, la parità fa giocare ancora.
    const pts = g.players.map((p) => points(g, p.id)), top = Math.max(...pts);
    const best = pts.flatMap((v, i) => (v === top ? [i] : []));
    if (top >= g.settings.target && best.length === 1) return win(g, best[0]);
  }
  if (g.nextSettings) { g.settings = g.nextSettings; g.nextSettings = null; }
  g.simultaneous = isSimultaneous(g);
  g.current = (g.current + 1) % g.players.length;
  g.round++; g.phase = 'roll'; g.dice = null; g.trades = [];
  for (const p of g.players) {
    p.cards.push(...p.fresh); p.fresh = [];
    p.cardPlayed = false; p.ready = false; p.freeBridges = 0;
  }
  if (!g.simultaneous) checkWin(g, g.current);
}

function setupOrder(n: number, step: number) { return step < n ? step : 2 * n - 1 - step; }

function build(g: Game, p: Player, a: Extract<Action, { t: 'faro' | 'ponte' | 'osservatorio' }>) {
  const setup = g.phase === 'setup';
  if (setup ? p.id !== g.current : !canAct(g, p)) fail('Non è il tuo turno.');
  const left = (k: keyof typeof LIMIT) => { if (used(g, p.id)[k] >= LIMIT[k]) fail('Hai finito questi pezzi.'); };
  if (a.t === 'faro') {
    if (setup && g.setupVertex >= 0) fail('Ora scegli il collegamento.');
    if (!legalFari(g.board, g, p.id, setup).includes(a.v)) fail('Qui non puoi costruire.');
    if (!setup) { left('faro'); pay(g, p, COST.faro); }
    g.owner[a.v] = p.id; g.level[a.v] = 1;
    log(g, { k: 'faro', p: p.id, at: { kind: 'v', id: a.v } });
    if (setup) {
      g.setupVertex = a.v;
      if (g.setupStep >= g.players.length) {
        const start = bag();
        for (const h of g.board.vertices[a.v].hexes) { const t = g.board.hexes[h].terrain; if (isRes(t)) start[t]++; }
        log(g, { k: 'produce', p: p.id, bag: take(g, p, start) });
      }
    }
  } else if (a.t === 'ponte') {
    if (setup && g.setupVertex < 0) fail('Prima posa l’edificio.');
    if (!legalLinks(g.board, g, p.id, undefined, setup ? g.setupVertex : -1).includes(a.e)) fail('Qui non puoi costruire.');
    const kind = linkKind(g.board, g, a.e)!;
    if (!setup) { left(kind); if (p.freeBridges > 0) p.freeBridges--; else pay(g, p, COST[kind]); }
    g.bridges[a.e] = p.id; g.boats[a.e] = kind === 'nave';
    log(g, { k: kind, p: p.id, at: { kind: 'e', id: a.e } });
    discover(g, p, a.e);
    if (setup) {
      g.setupVertex = -1; g.setupStep++;
      if (g.setupStep === 2 * g.players.length) { g.current = g.players.length - 1; nextTurn(g); }
      else g.current = setupOrder(g.players.length, g.setupStep);
    }
  } else {
    if (setup) fail('Non ancora.');
    if (!legalOsservatori(g, p.id).includes(a.v)) fail('Serve un tuo edificio da ampliare.');
    left('osservatorio'); pay(g, p, COST.osservatorio);
    g.level[a.v] = 2;
    log(g, { k: 'osservatorio', p: p.id, at: { kind: 'v', id: a.v } });
  }
}

/** Chi arriva accanto alla nebbia la dirada: riceve 2 risorse di quell'isola e un soffio. */
function discover(g: Game, p: Player, e: number) {
  const { a, b } = g.board.edges[e];
  for (const h of new Set([a, b].flatMap((v) => g.board.vertices[v].hexes))) {
    if (!g.hidden.includes(h)) continue;
    g.hidden = g.hidden.filter((x) => x !== h);
    p.found++; p.breath = Math.min(BREATH_MAX, p.breath + 1);
    const t = g.board.hexes[h].terrain;
    log(g, { k: 'scopri', p: p.id, bag: isRes(t) ? take(g, p, { [t]: 2 }) : bag(), at: { kind: 'h', id: h } });
  }
}

/** Applica un'azione. Se la mossa non è valida lancia RuleError e la partita resta com'era. */
export function apply(prev: Game, pid: number, a: Action): Game {
  const { board, ...rest } = prev;
  const g: Game = { board, ...structuredClone(rest) };
  const p = g.players[pid] ?? fail('Giocatore sconosciuto.');
  if (g.phase === 'over') fail('La partita è finita.');
  const mustAct = () => { if (!canAct(g, p)) fail('Non è il tuo turno.'); };

  switch (a.t) {
    case 'faro': case 'ponte': case 'osservatorio': build(g, p, a); break;
    case 'roll': {
      if (g.phase !== 'roll' || pid !== g.current) fail('Non puoi tirare i dadi adesso.');
      g.dice = [1 + randInt(g, 6), 1 + randInt(g, 6)];
      const sum = g.dice[0] + g.dice[1];
      g.stats.rolls[sum]++;
      log(g, { k: 'dadi', p: pid, dice: g.dice });
      if (sum !== 7) { produce(g, sum); g.phase = 'main'; break; }
      for (const q of g.players) if (total(q.hand) > g.settings.handLimit) q.mustDiscard = Math.floor(total(q.hand) / 2);
      g.stormReturn = 'main';
      g.phase = g.players.some((q) => q.mustDiscard) ? 'discard' : 'storm';
      break;
    }
    case 'discard': {
      const b = cleanBag(a.bag);
      if (g.phase !== 'discard' || !p.mustDiscard) fail('Non devi scartare.');
      if (total(b) !== p.mustDiscard) fail(`Devi scartare ${p.mustDiscard} risorse.`);
      pay(g, p, b);
      g.stats.lost[pid] += total(b);
      p.mustDiscard = 0;
      log(g, { k: 'scarta', p: pid, n: total(b) });
      if (g.players.every((q) => !q.mustDiscard)) g.phase = 'storm';
      break;
    }
    case 'storm': {
      if (g.phase !== 'storm' || pid !== g.current) fail('Non puoi spostare la tempesta adesso.');
      if (!g.board.hexes[a.hex] || !isLand(g.board, g, a.hex) || a.hex === g.storm) fail('Scegli un’altra isola.');
      moveStorm(g, p, a.hex, a.victim);
      g.phase = g.stormReturn;
      break;
    }
    case 'end':
      mustAct();
      if (g.simultaneous) {
        p.ready = true;
        g.trades = g.trades.filter((t) => t.from !== pid);
        if (g.players.every((q) => q.ready)) nextTurn(g);
      } else nextTurn(g);
      break;
    case 'unready':
      if (g.phase !== 'main' || !g.simultaneous) fail('Non serve adesso.');
      p.ready = false;
      break;
    case 'buy': {
      mustAct();
      if (!g.deck.length) fail('Le carte Vento sono finite.');
      pay(g, p, COST.vento);
      const c = g.deck.pop()!;
      p.fresh.push(c);
      log(g, { k: 'compra', p: pid, card: c, only: [pid] });
      break;
    }
    case 'card': playCard(g, p, a.card, a.res); break;
    case 'breath': {
      mustAct();
      const r = cleanRes(a.res);
      if (p.breath < BREATH_COST) fail(`Servono ${BREATH_COST} soffi.`);
      if (g.bank[r] < 1) fail('Il deposito è vuoto.');
      p.breath -= BREATH_COST;
      take(g, p, { [r]: 1 });
      log(g, { k: 'soffio', p: pid, bag: { [r]: 1 } });
      break;
    }
    case 'bank': {
      mustAct();
      const give = cleanRes(a.give), get = cleanRes(a.get), n = rate(g.board, g, pid, give);
      if (give === get) fail('Scegli due risorse diverse.');
      if (g.bank[get] < 1) fail('Il deposito è vuoto.');
      pay(g, p, { [give]: n });
      take(g, p, { [get]: 1 });
      log(g, { k: 'banca', p: pid, n, res: give, bag: { [get]: 1 } });
      break;
    }
    case 'offer': {
      mustAct();
      const give = cleanBag(a.give), get = cleanBag(a.get);
      if (!total(give) || !total(get)) fail('Indica cosa dai e cosa vuoi.');
      if (RES.some((r) => give[r] && get[r])) fail('Non puoi dare e chiedere la stessa risorsa.');
      if (!has(p.hand, give)) fail('Non hai abbastanza risorse.');
      if (g.trades.filter((t) => t.from === pid).length >= 2) fail('Hai già due offerte aperte.');
      g.trades.push({ id: g.nextId++, from: pid, give, get, yes: [], no: [], auto: [] });
      break;
    }
    case 'answer': {
      const t = g.trades.find((x) => x.id === a.id) ?? fail('Offerta non più valida.');
      if (t.from === pid) fail('È la tua offerta.');
      if (a.yes && !has(p.hand, t.get)) fail('Non hai le risorse richieste.');
      t.yes = t.yes.filter((x) => x !== pid); t.no = t.no.filter((x) => x !== pid);
      (a.yes ? t.yes : t.no).push(pid);
      break;
    }
    case 'confirm': {
      const t = g.trades.find((x) => x.id === a.id) ?? fail('Offerta non più valida.');
      const q = g.players[a.with];
      if (t.from !== pid || !t.yes.includes(a.with)) fail('Questo scambio non è possibile.');
      mustAct();
      if (!has(p.hand, t.give) || !has(q.hand, t.get)) fail('Le risorse non ci sono più.');
      move(p.hand, q.hand, t.give); move(q.hand, p.hand, t.get);
      g.trades = g.trades.filter((x) => x !== t);
      g.stats.trades[pid]++; g.stats.trades[a.with]++;
      log(g, { k: 'scambio', p: pid, to: a.with });
      break;
    }
    case 'cancel':
      g.trades = g.trades.filter((t) => t.id !== a.id || t.from !== pid);
      break;
    default: fail('Azione sconosciuta.');
  }
  refreshTrades(g);
  if (g.phase !== 'setup' && g.phase !== 'over') {
    refreshObjectives(g);
    if (!g.simultaneous && g.phase === 'main') checkWin(g, g.current);
  }
  return g;
}

/** Dopo ogni mossa si ricontrolla chi può davvero accettare, così nessuno deve rifiutare a mano. */
function refreshTrades(g: Game) {
  for (const t of g.trades) {
    t.auto = g.players.filter((q) => q.id !== t.from && !has(q.hand, t.get)).map((q) => q.id);
    t.yes = t.yes.filter((q) => !t.auto.includes(q));
  }
}
export const tradeDead = (g: Pick<Game, 'players'>, t: Trade) => !t.yes.length && new Set([...t.no, ...t.auto]).size >= g.players.length - 1;

function moveStorm(g: Game, p: Player, hex: number, victim: number) {
  g.storm = hex;
  const possible = stormVictims(g.board, g, hex, p.id).filter((v) => total(g.players[v].hand) > 0);
  log(g, { k: 'tempesta', p: p.id, at: { kind: 'h', id: hex } });
  if (!possible.length) return;
  const q = g.players[possible.includes(victim) ? victim : fail('Scegli a chi prendere una risorsa.')];
  let i = Math.floor(rand(g) * total(q.hand));
  const r = RES.find((x) => (i -= q.hand[x]) < 0)!;
  move(q.hand, p.hand, { [r]: 1 });
  g.stats.lost[q.id]++;
  // Chi viene colpito si consola con un soffio.
  q.breath = Math.min(BREATH_MAX, q.breath + 1);
  log(g, { k: 'ruba', p: p.id, to: q.id, res: r, only: [p.id, q.id] });
}

function playCard(g: Game, p: Player, c: Card, res?: Res[]) {
  if (!canAct(g, p)) fail('Non è il tuo turno.');
  if (p.cardPlayed) fail('Puoi giocare una sola carta per turno.');
  const i = p.cards.indexOf(c);
  if (i < 0) fail('Non hai questa carta, o l’hai appena comprata.');
  if (c === 'reliquia') fail('La reliquia vale già un punto.');
  if (c === 'levante') {
    if (!Array.isArray(res) || res.length !== 2) fail('Scegli due risorse.');
    const want = bag();
    for (const r of res!) want[cleanRes(r)]++;
    if (!has(g.bank, want)) fail('Il deposito non ha queste risorse.');
    take(g, p, want);
  } else if (c === 'maestrale') {
    const u = used(g, p.id);
    if (!(['ponte', 'nave'] as const).some((k) => u[k] < LIMIT[k] && legalLinks(g.board, g, p.id, k).length)) fail('Non hai dove costruire.');
    p.freeBridges += 2;
  } else if (c === 'zefiro') {
    p.breath = Math.min(BREATH_MAX, p.breath + 4);
  } else {
    // Scirocco: la tempesta si sposta sull'isola avversaria più ricca, colpendo chi è in testa.
    const target = bestStormHex(g, p.id);
    moveStorm(g, p, target.hex, target.victim);
  }
  p.cards.splice(i, 1);
  p.cardPlayed = true; p.playedCards++;
  log(g, { k: 'carta', p: p.id, card: c });
}

/** L'isola dove la tempesta fa più danno agli avversari in testa senza colpire `p`. */
export function bestStormHex(g: Game, p: number): { hex: number; victim: number } {
  let best = { hex: g.storm, victim: -1 }, score = -Infinity;
  g.board.hexes.forEach((h, i) => {
    if (i === g.storm || !isLand(g.board, g, i)) return;
    const w = h.num ? 6 - Math.abs(7 - h.num) : 0;
    let s = 0;
    for (const v of h.v) {
      const o = g.owner[v];
      if (o >= 0) s += o === p ? -20 : w * g.level[v] * (1 + points(g, o, false) / 4);
    }
    if (s <= score) return;
    const vs = stormVictims(g.board, g, i, p).filter((v) => total(g.players[v].hand) > 0);
    vs.sort((x, y) => points(g, y, false) - points(g, x, false) || total(g.players[y].hand) - total(g.players[x].hand));
    score = s; best = { hex: i, victim: vs[0] ?? -1 };
  });
  return best;
}

/** La mappa come la vedono i giocatori: le isole nella nebbia non rivelano nulla. */
export const publicBoard = (g: Game): Board => ({
  // Le isole scoperte restano segnate come ricche; quelle nella nebbia si vedono comunque.
  ...g.board,
  hexes: g.board.hexes.map((h, i) => (g.hidden.includes(i) ? { ...h, terrain: 'ignota', num: 0 } : h)),
});

/** La partita vista da un giocatore (-1 = spettatore), senza le informazioni segrete degli altri. */
export function viewFor(g: Game, you: number): View {
  const { board: _b, players, deck, rng: _r, ...pub } = g;
  const me = players[you];
  const over = g.phase === 'over';
  return {
    ...pub,
    log: g.log.map((e) => {
      if (!e.only || e.only.includes(you)) return e;
      const { res: _x, card: _c, ...open } = e;
      return open;
    }),
    // Chi ha rifiutato, e chi non ha le risorse, resta affar suo.
    trades: g.trades.map((t) => ({ ...t, no: t.no.filter((q) => q === you), auto: t.auto.filter((q) => q === you), dead: tradeDead(g, t) })),
    you, deckCount: deck.length,
    players: players.map((p) => {
      const u = used(g, p.id);
      return {
        id: p.id, name: p.name, color: p.color, bot: p.bot, ready: p.ready, mustDiscard: p.mustDiscard,
        handCount: total(p.hand), cardCount: p.cards.length + p.fresh.length, playedCards: p.playedCards,
        breath: p.breath, points: points(g, p.id, over),
        found: p.found,
        bridgesLeft: LIMIT.ponte - u.ponte, boatsLeft: LIMIT.nave - u.nave, farosLeft: LIMIT.faro - u.faro, ossLeft: LIMIT.osservatorio - u.osservatorio,
      };
    }),
    me: me ? { hand: me.hand, cards: me.cards, fresh: me.fresh, freeBridges: me.freeBridges, cardPlayed: me.cardPlayed, points: points(g, you) } : null,
  };
}
