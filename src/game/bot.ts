import { isRes, RES, type Action, type Bag, type Game, type Player, type Res, type Trade } from './types';
import { bag, bestStormHex, BREATH_COST, canAct, COST, has, legalFari, legalOsservatori, legalLinks, LIMIT, linkKind, rate, richness, total, tradeDead, used } from './engine';
import { pips } from './board';

type Goal = 'osservatorio' | 'faro' | 'ponte' | 'nave' | 'vento';

function income(g: Game, p: number): Bag {
  const b = bag();
  g.owner.forEach((o, v) => {
    if (o !== p) return;
    for (const h of g.board.vertices[v].hexes) {
      const x = g.board.hexes[h];
      if (isRes(x.terrain)) b[x.terrain] += pips(x.num) * (g.level[v] + richness(g.board, h));
    }
  });
  return b;
}

/** Quanto vale un incrocio: probabilità, risorse che mancano ancora, scali. */
function spotValue(g: Game, p: number, v: number, inc: Bag): number {
  const vx = g.board.vertices[v];
  let s = 0;
  const seen = new Set<string>();
  for (const h of vx.hexes) {
    const x = g.board.hexes[h];
    // Della nebbia un bot sa quanto un giocatore: cioè niente, ma scoprire conviene.
    if (g.hidden.includes(h)) { s += 6; continue; }
    if (!isRes(x.terrain)) continue;
    s += pips(x.num) * (1 + richness(g.board, h)) * (inc[x.terrain] === 0 ? 1.5 : 1);
    if (!seen.has(x.terrain)) s += 0.8;
    seen.add(x.terrain);
  }
  if (vx.dock >= 0) { const r = g.board.docks[vx.dock].res; s += r === null ? 1.2 : inc[r] > 4 ? 2.5 : 0.6; }
  return s;
}

const maxBy = <T>(a: T[], f: (x: T) => number): T | undefined => {
  let best: T | undefined, s = -Infinity;
  for (const x of a) { const v = f(x); if (v > s) { s = v; best = x; } }
  return best;
};

/** Solo per le prove di bilanciamento: 0 o 1 fa ignorare le navi ai giocatori pari o dispari. */
let landlubber = -1;
export const setLandlubbers = (parity: number) => { landlubber = parity; };

/** Il collegamento che avvicina di più a un buon incrocio libero, guardando qualche passo avanti. */
function bestBridge(g: Game, p: number, explore = landlubber !== p % 2): { e: number; kind: 'ponte' | 'nave'; score: number } | null {
  const inc = income(g, p), { vertices, edges, hexes } = g.board, u = used(g, p);
  const solid = (v: number) => vertices[v].hexes.some((h) => hexes[h].terrain !== 'mare');
  const free = (v: number) => g.owner[v] < 0 && solid(v) && vertices[v].adj.every((a) => g.owner[a] < 0);
  let best: { e: number; kind: 'ponte' | 'nave'; score: number } | null = null;
  for (const e of legalLinks(g.board, g, p)) {
    const kind = linkKind(g.board, g, e)!;
    if (u[kind] >= LIMIT[kind] || (kind === 'nave' && !explore)) continue;
    const mine = (v: number) => g.owner[v] === p || vertices[v].edges.some((o) => g.bridges[o] === p);
    // Una nave costa metà di un ponte: la distanza si misura in risorse, non in tratti.
    const step = (o: number) => (linkKind(g.board, g, o) === 'nave' ? 0.5 : 1);
    let front = [edges[e].a, edges[e].b].filter((v) => !mine(v)).map((v) => ({ v, d: step(e) }));
    const seen = new Set(front.map((x) => x.v));
    let score = 0;
    for (let hop = 0; hop < 5 && front.length; hop++) {
      const next: typeof front = [];
      for (const { v, d } of front) {
        if (free(v)) score = Math.max(score, spotValue(g, p, v, inc) / (d + 0.6));
        // Scoprire un'isola rende subito due risorse e un soffio.
        if (explore && vertices[v].hexes.some((h) => g.hidden.includes(h))) score = Math.max(score, 10 / (d + 0.6));
        if (g.owner[v] >= 0) continue;
        for (const o of vertices[v].edges) {
          const w = edges[o].a === v ? edges[o].b : edges[o].a;
          if (g.bridges[o] >= 0 || seen.has(w) || d + step(o) > 3.5 || (!explore && step(o) < 1)) continue;
          seen.add(w); next.push({ v: w, d: d + step(o) });
        }
      }
      front = next;
    }
    if (g.objectives.some((o) => o.id === 'rotta' && o.holder !== p)) score += 0.5;
    if (!best || score > best.score) best = { e, kind, score };
  }
  return best;
}

const missing = (hand: Bag, c: Partial<Bag>) => bag(Object.fromEntries(RES.map((r) => [r, Math.max(0, (c[r] ?? 0) - hand[r])])));

function goals(g: Game, p: Player): Goal[] {
  const u = used(g, p.id), out: Goal[] = [];
  const spots = u.faro < LIMIT.faro ? legalFari(g.board, g, p.id).length : 0;
  if (spots) out.push('faro');
  if (u.faro && u.osservatorio < LIMIT.osservatorio) out.push('osservatorio');
  const link = !spots && u.faro < LIMIT.faro ? bestBridge(g, p.id) : null;
  if (link) out.unshift(link.kind);
  if (g.deck.length) out.push('vento');
  // Prima l'obiettivo più vicino, a parità quello in cima.
  return out.sort((a, b) => total(missing(p.hand, COST[a])) - total(missing(p.hand, COST[b])));
}

/** Cosa si può cedere senza rinunciare all'obiettivo. */
const spare = (hand: Bag, c: Partial<Bag>) => bag(Object.fromEntries(RES.map((r) => [r, Math.max(0, hand[r] - (c[r] ?? 0))])));

export function answerTrade(g: Game, p: Player, t: Trade): boolean {
  if (!has(p.hand, t.get)) return false;
  const goal = goals(g, p)[0];
  if (!goal) return false;
  const need = missing(p.hand, COST[goal]), extra = spare(p.hand, COST[goal]);
  const useful = RES.some((r) => t.give[r] && need[r]);
  return has(extra, t.get) && (useful ? total(t.give) + 1 >= total(t.get) : total(t.give) > total(t.get));
}

/** La prossima mossa di un bot, oppure null se non ha nulla da fare ora. */
export function botAction(g: Game, pid: number): Action | null {
  const p = g.players[pid], easy = g.settings.botLevel === 'tranquillo';
  if (g.phase === 'setup') {
    if (g.current !== pid) return null;
    if (g.setupVertex < 0) {
      const inc = income(g, pid);
      const spots = legalFari(g.board, g, pid, true);
      const ranked = spots.map((v) => ({ v, s: spotValue(g, pid, v, inc) })).sort((a, b) => b.s - a.s);
      return { t: 'faro', v: ranked[easy ? Math.min(ranked.length - 1, 5) : 0].v };
    }
    const from = g.setupVertex, inc = income(g, pid), { edges, vertices } = g.board;
    const e = maxBy(legalLinks(g.board, g, pid, undefined, from), (e) => {
      const to = edges[e].a === from ? edges[e].b : edges[e].a;
      return Math.max(0, ...vertices[to].adj.filter((v) => v !== from && g.owner[v] < 0 && vertices[v].adj.every((a) => g.owner[a] < 0)).map((v) => spotValue(g, pid, v, inc)));
    });
    return e === undefined ? null : { t: 'ponte', e };
  }
  if (g.phase === 'roll') return g.current === pid ? { t: 'roll' } : null;
  if (g.phase === 'discard') {
    if (!p.mustDiscard) return null;
    const left = { ...p.hand }, drop = bag();
    for (let i = 0; i < p.mustDiscard; i++) { const r = maxBy([...RES], (r) => left[r])!; left[r]--; drop[r]++; }
    return { t: 'discard', bag: drop };
  }
  if (g.phase === 'storm') return g.current === pid ? { t: 'storm', ...bestStormHex(g, pid) } : null;
  if (g.phase !== 'main') return null;

  for (const t of g.trades) if (t.from !== pid && !t.yes.includes(pid) && !t.no.includes(pid) && !t.auto.includes(pid)) return { t: 'answer', id: t.id, yes: answerTrade(g, p, t) };
  if (!canAct(g, p)) return null;
  const mine = g.trades.find((t) => t.from === pid);
  if (mine) {
    const ok = mine.yes.find((q) => has(g.players[q].hand, mine.get));
    if (ok !== undefined && has(p.hand, mine.give)) return { t: 'confirm', id: mine.id, with: ok };
    if (tradeDead(g, mine) || mine.no.length + mine.yes.length + mine.auto.length >= g.players.length - 1) return { t: 'cancel', id: mine.id };
    return null; // aspetta le risposte; l'host annulla dopo qualche secondo
  }

  const u = used(g, pid);
  if (p.freeBridges > 0) { const b = bestBridge(g, pid); if (b) return { t: 'ponte', e: b.e }; }
  if (has(p.hand, COST.osservatorio) && u.osservatorio < LIMIT.osservatorio) {
    const v = maxBy(legalOsservatori(g, pid), (v) => g.board.vertices[v].hexes.reduce((s, h) => s + pips(g.board.hexes[h].num), 0));
    if (v !== undefined) return { t: 'osservatorio', v };
  }
  if (has(p.hand, COST.faro) && u.faro < LIMIT.faro) {
    const inc = income(g, pid), v = maxBy(legalFari(g.board, g, pid), (v) => spotValue(g, pid, v, inc));
    if (v !== undefined) return { t: 'faro', v };
  }
  if (!p.cardPlayed) {
    const goal = goals(g, p)[0];
    if (p.cards.includes('scirocco') && (!easy || g.round % 3 === 0)) return { t: 'card', card: 'scirocco' };
    if (p.cards.includes('levante') && goal) {
      const need = missing(p.hand, COST[goal]), pick = RES.flatMap((r) => Array<Res>(need[r]).fill(r)).slice(0, 2);
      while (pick.length < 2) pick.push('cristallo');
      if (has(g.bank, pick.reduce((b, r) => (b[r]++, b), bag()))) return { t: 'card', card: 'levante', res: pick };
    }
    if (p.cards.includes('maestrale') && u.ponte + 2 <= LIMIT.ponte && (bestBridge(g, pid)?.score ?? 0) > 1) return { t: 'card', card: 'maestrale' };
    if (p.cards.includes('zefiro') && p.breath <= 2) return { t: 'card', card: 'zefiro' };
  }
  const list = goals(g, p), goal = list[0];
  if ((goal === 'ponte' || goal === 'nave') && has(p.hand, COST[goal])) return { t: 'ponte', e: bestBridge(g, pid)!.e };
  if (goal === 'vento' && has(p.hand, COST.vento)) return { t: 'buy' };
  if (goal) {
    const need = missing(p.hand, COST[goal]), want = maxBy(RES.filter((r) => need[r] > 0 && g.bank[r] > 0), (r) => need[r]);
    if (want) {
      if (p.breath >= BREATH_COST) return { t: 'breath', res: want };
      const extra = spare(p.hand, COST[goal]);
      const give = maxBy(RES.filter((r) => extra[r] >= rate(g.board, g, pid, r)), (r) => extra[r]);
      if (give) return { t: 'bank', give, get: want };
      const lot = maxBy(RES.filter((r) => extra[r] > 0 && r !== want), (r) => extra[r]);
      // Una sola offerta per turno, ricavata dal registro per non tenere altro stato.
      if (!easy && lot && !offeredThisTurn(g, pid)) return { t: 'offer', give: bag({ [lot]: extra[lot] > 2 ? 2 : 1 }), get: bag({ [want]: 1 }) };
    }
  }
  // Mano troppo piena: meglio spendere che rischiare la tempesta.
  if (total(p.hand) > g.settings.handLimit) {
    if (has(p.hand, COST.vento) && g.deck.length) return { t: 'buy' };
    { const b = bestBridge(g, pid); if (b && has(p.hand, COST[b.kind])) return { t: 'ponte', e: b.e }; }
  }
  return { t: 'end' };
}

/** I bot fanno al massimo un'offerta per turno: la memoria sta fuori dalla partita. */
const offers = new Map<number, string>();
let gameTag = 0;
export const resetBotMemory = () => { offers.clear(); gameTag++; };
export const noteOffer = (g: Game, pid: number) => offers.set(pid, gameTag + ':' + g.round);
const offeredThisTurn = (g: Game, pid: number) => offers.get(pid) === gameTag + ':' + g.round;
