import { describe, expect, it } from 'vitest';
import { apply, bag, isLand, newGame, points, publicBoard, RuleError, total, viewFor, waitingFor } from '../src/game/engine';
import { botAction, noteOffer, resetBotMemory } from '../src/game/bot';
import { waysToGet } from '../src/game/suggest';
import { islandCount, makeBoard } from '../src/game/board';
import { DEFAULT_SETTINGS, isRes, MAPS, RES, type Game, type Settings } from '../src/game/types';

const make = (n: number, seed: number, s: Partial<Settings> = {}) =>
  newGame({ players: Array.from({ length: n }, (_, i) => ({ name: 'G' + i, color: i, bot: true })), settings: { ...DEFAULT_SETTINGS, ...s }, seed });

const inGame = (g: Game) => RES.map((r) => g.bank[r] + g.players.reduce((t, p) => t + p.hand[r], 0));

function play(g: Game, max = 40000): Game {
  resetBotMemory();
  const stock = inGame(g);
  for (let i = 0; i < max && g.phase !== 'over'; i++) {
    let moved = false;
    for (const p of g.players) {
      const a = botAction(g, p.id);
      if (!a) continue;
      if (a.t === 'offer') noteOffer(g, p.id);
      g = apply(g, p.id, a); moved = true;
      if (g.phase === 'over') break;
    }
    expect(moved, `fermi in fase ${g.phase}, attesi ${waitingFor(g)}`).toBe(true);
    expect(inGame(g)).toEqual(stock);
    for (const p of g.players) expect(Math.min(...RES.map((r) => p.hand[r]))).toBeGreaterThanOrEqual(0);
  }
  return g;
}
/** Porta la partita alla fine del piazzamento iniziale. */
function afterSetup(n: number, seed: number, s: Partial<Settings> = {}) {
  let g = make(n, seed, s);
  while (g.phase === 'setup') g = apply(g, g.current, botAction(g, g.current)!);
  return g;
}

describe('mappa', () => {
  it.each([2, 3, 4, 5, 6, 7, 8, 9, 10])('per %i giocatori è valida', (n) => {
    for (let seed = 1; seed <= 25; seed++) {
      const b = makeBoard({ rng: seed }, n);
      expect(b.hexes.length).toBe(islandCount(n));
      // Eulero: una sola massa senza buchi.
      expect(b.vertices.length - b.edges.length + b.hexes.length).toBe(1);
      for (const e of b.edges) if (e.hexes.length === 2) {
        const [x, y] = e.hexes.map((h) => b.hexes[h].num);
        expect([6, 8].includes(x) && [6, 8].includes(y)).toBe(false);
      }
      for (const h of b.hexes) expect(h.num === 0).toBe(h.terrain === 'vortice');
      expect(new Set(b.docks.map((d) => d.edge)).size).toBe(b.docks.length);
    }
  });
});

describe('partite complete fra bot', () => {
  it.each([2, 4, 6, 8, 10])('%i giocatori arrivano alla fine', (n) => {
    for (const turnMode of ['classici', 'simultanei'] as const) for (const seed of [1, 2]) {
      const g = play(make(n, seed, { turnMode }));
      expect(g.phase).toBe('over');
      expect(points(g, g.winner)).toBeGreaterThanOrEqual(g.settings.target);
    }
  }, 120000);
});

describe('regole', () => {
  it('auto passa ai turni simultanei sopra i 6 giocatori', () => {
    expect(make(6, 1).simultaneous).toBe(false);
    expect(make(7, 1).simultaneous).toBe(true);
  });
  it('un cambio di modalità vale dal turno successivo', () => {
    let g = afterSetup(3, 5, { turnMode: 'classici' });
    g = { ...g, phase: 'main', nextSettings: { ...g.settings, turnMode: 'simultanei' } };
    expect(g.simultaneous).toBe(false);
    expect(apply(g, g.current, { t: 'end' }).simultaneous).toBe(true);
  });
  it('rifiuta mosse fuori turno e lascia la partita intatta', () => {
    const g = afterSetup(3, 5), before = JSON.stringify(g);
    expect(() => apply(g, (g.current + 1) % 3, { t: 'roll' })).toThrow(RuleError);
    expect(() => apply(g, g.current, { t: 'end' })).toThrow(RuleError);
    expect(JSON.stringify(g)).toBe(before);
  });
  it('rifiuta quantità false arrivate dalla rete', () => {
    const g = { ...afterSetup(3, 5), phase: 'main' as const };
    for (const n of [-1, 0.5, NaN, '3']) {
      expect(() => apply(g, g.current, { t: 'offer', give: bag({ ambra: n as number }), get: bag({ lino: 1 }) })).toThrow(RuleError);
    }
    expect(() => apply(g, g.current, { t: 'breath', res: '__proto__' as never })).toThrow(RuleError);
  });
  it('lo scambio sposta le risorse solo se entrambi le hanno', () => {
    let g = structuredClone(afterSetup(3, 5, { turnMode: 'classici' }));
    g.phase = 'main';
    const a = g.current, b = (a + 1) % 3;
    g.players[a].hand = bag({ ambra: 1 }); g.players[b].hand = bag({ lino: 1 });
    g = apply(g, a, { t: 'offer', give: bag({ ambra: 1 }), get: bag({ lino: 1 }) });
    const id = g.trades[0].id;
    expect(() => apply(g, a, { t: 'confirm', id, with: b })).toThrow(RuleError);
    g = apply(g, b, { t: 'answer', id, yes: true });
    g = apply(g, a, { t: 'confirm', id, with: b });
    expect(g.players[a].hand).toEqual(bag({ lino: 1 }));
    expect(g.players[b].hand).toEqual(bag({ ambra: 1 }));
  });
  it('chi non produce riceve un soffio', () => {
    let g = afterSetup(4, 9);
    const before = g.players.map((p) => p.breath);
    while (g.phase === 'roll') g = apply(g, g.current, { t: 'roll' });
    if (g.phase === 'main') {
      const producers = new Set(g.log.slice(g.log.findIndex((e) => e.k === 'dadi')).filter((e) => e.k === 'produce').map((e) => e.p));
      g.players.forEach((p, i) => expect(p.breath).toBe(before[i] + (producers.has(i) ? 0 : 1)));
    }
  });
  it('la vista non svela mani, mazzo o seme degli altri', () => {
    const g = play(make(4, 3), 60);
    const v = viewFor(g, 1), txt = JSON.stringify(v);
    expect(txt).not.toContain('"rng"');
    expect(txt).not.toContain('"deck"');
    expect(v.players.every((p) => !('hand' in p) && !('cards' in p))).toBe(true);
    for (const e of v.log) if (e.only && !e.only.includes(1)) { expect(e.res).toBeUndefined(); expect(e.card).toBeUndefined(); }
    expect(v.players[2].handCount).toBe(total(g.players[2].hand));
  });
});

describe('modalità', () => {
  it('la classica ha sempre gli stessi obiettivi, Nembora ne pesca di diversi', () => {
    const goals = (world: 'classica' | 'nembora') => new Set([1, 2, 3, 4, 5, 6].map((s) => make(4, s, { world }).objectives.map((o) => o.id).join()));
    expect([...goals('classica')]).toEqual(['rotta,costa,astronomo']);
    expect(goals('nembora').size).toBeGreaterThan(1);
  });
  it('una partita classica arriva alla fine', () => {
    expect(play(make(5, 4, { world: 'classica' })).phase).toBe('over');
  });
  it('il registro dice dove si è costruito', () => {
    const g = afterSetup(3, 2);
    expect(g.log.filter((e) => e.k === 'faro').every((e) => g.owner[e.at!.id] === e.p)).toBe(true);
  });
});

describe('mappe fisse ed espansione', () => {
  const shape = (b: ReturnType<typeof makeBoard>) => b.hexes.filter((h) => h.terrain !== 'mare').map((h) => h.q + ',' + h.r).sort().join(' ');
  it.each(MAPS.filter((m) => m !== 'casuale'))('%s: forma fissa, risorse mischiate, terra unita', (map) => {
    for (const n of [2, 3, 4, 5, 6, 7, 8, 9, 10]) {
      const [a, b] = [1, 2].map((rng) => makeBoard({ rng }, n, map));
      expect(shape(a)).toBe(shape(b));
      expect(a.hexes.map((h) => h.terrain)).not.toEqual(b.hexes.map((h) => h.terrain));
      expect(a.hexes.length).toBe(islandCount(n));
      const seen = new Set([0]), q = [0];
      while (q.length) for (const v of a.vertices[q.pop()!].adj) if (!seen.has(v)) { seen.add(v); q.push(v); }
      expect(seen.size).toBe(a.vertices.length);
      for (const e of a.edges) if (e.hexes.length === 2) expect(e.hexes.every((h) => [6, 8].includes(a.hexes[h].num))).toBe(false);
    }
  });
  it.each([2, 4, 7, 10])('con il mare in %i ogni isola lontana è separata e raggiungibile', (n) => {
    for (const map of MAPS) for (const rng of [1, 2, 3]) {
      const b = makeBoard({ rng }, n, map, true), far = new Set(b.far);
      expect(far.size).toBeGreaterThanOrEqual(5);
      for (const h of far) expect(isRes(b.hexes[h].terrain)).toBe(true);
      const touches = (v: number, f: (h: number) => boolean) => b.vertices[v].hexes.some(f);
      const main = (h: number) => !far.has(h) && b.hexes[h].terrain !== 'mare';
      expect(b.vertices.some((_, v) => touches(v, main) && touches(v, (h) => far.has(h)))).toBe(false);
      // Dalla terra principale, passando solo per lati che toccano mare o terra, si arriva a tutte.
      const seen = new Set(b.vertices.flatMap((_, v) => (touches(v, main) ? [v] : []))), q = [...seen];
      while (q.length) { const v = q.pop()!; for (const e of b.vertices[v].edges) { if (b.edges[e].hexes.every((h) => far.has(h))) continue; const w = b.edges[e].a === v ? b.edges[e].b : b.edges[e].a; if (!seen.has(w)) { seen.add(w); q.push(w); } } }
      for (const h of far) expect(b.hexes[h].v.some((v) => seen.has(v))).toBe(true);
    }
  });
  it('partite complete con navi e scoperte', () => {
    let found = 0;
    for (const [n, map] of [[3, 'casuale'], [5, 'laguna'], [8, 'stretto']] as const) {
      const g = play(make(n, 11, { map, sea: true }));
      expect(g.phase).toBe('over');
      expect(g.boats.every((x, e) => !x || g.bridges[e] >= 0)).toBe(true);
      found += g.players.reduce((t, p) => t + p.found, 0);
    }
    expect(found).toBeGreaterThan(0);
  }, 60000);
  it('la nebbia non rivela terreno né numero, e non ci si può costruire o portare la tempesta', () => {
    const g = afterSetup(4, 3, { sea: true }), b = publicBoard(g);
    expect(g.hidden.length).toBeGreaterThan(0);
    for (const h of g.hidden) {
      expect(b.hexes[h]).toMatchObject({ terrain: 'ignota', num: 0 });
      expect(isLand(g.board, g, h)).toBe(false);
      expect(() => apply({ ...g, phase: 'storm' }, g.current, { t: 'storm', hex: h, victim: -1 })).toThrow(RuleError);
    }
  });
});

describe('scambi e isole ricche', () => {
  it('chi non ha la risorsa rifiuta da solo, e rientra se la ottiene', () => {
    let g = structuredClone(afterSetup(3, 5, { turnMode: 'classici' }));
    g.phase = 'main';
    const a = g.current, [b, c] = [(a + 1) % 3, (a + 2) % 3];
    g.players[a].hand = bag({ ambra: 2, miele: 1 }); g.players[b].hand = bag(); g.players[c].hand = bag({ lino: 1 });
    g = apply(g, a, { t: 'offer', give: bag({ ambra: 1 }), get: bag({ lino: 1 }) });
    expect(g.trades[0].auto).toEqual([b]);
    // Chi propone non viene a sapere chi non ha la risorsa.
    expect(viewFor(g, a).trades[0]).toMatchObject({ auto: [], no: [], dead: false });
    expect(viewFor(g, b).trades[0].auto).toEqual([b]);
    g = apply(g, c, { t: 'answer', id: g.trades[0].id, yes: false });
    expect(viewFor(g, a).trades[0].dead).toBe(true);
    g.players[b].hand = bag({ lino: 1 });
    g = apply(g, b, { t: 'answer', id: g.trades[0].id, yes: true });
    expect(g.trades[0]).toMatchObject({ auto: [], yes: [b] });
  });
  it('un edificio su un’isola lontana raccoglie una risorsa in più', () => {
    const g = structuredClone(afterSetup(3, 4, { sea: true })), h = g.board.far![0], hex = g.board.hexes[h], t = hex.terrain as 'ambra';
    g.hidden = []; g.owner.fill(-1); g.owner[hex.v[0]] = 0; g.level[hex.v[0]] = 1;
    for (let k = 0; k < 400; k++) {
      const r = apply({ ...g, rng: k * 977 }, g.current, { t: 'roll' });
      if (r.dice![0] + r.dice![1] !== hex.num) continue;
      const got = r.log.filter((e) => e.k === 'produce' && e.p === 0).at(-1)!.bag![t]!;
      const same = g.board.vertices[hex.v[0]].hexes.filter((x) => g.board.hexes[x].terrain === t && g.board.hexes[x].num === hex.num).length;
      expect(got).toBe(2 * same);
      return;
    }
    throw new Error('numero mai uscito');
  });
});

describe('scambio suggerito', () => {
  const rates = bag({ ambra: 4, rame: 3, lino: 4, miele: 4, cristallo: 4 }), bank = bag({ ambra: 9, rame: 9, lino: 9, miele: 9, cristallo: 9 });
  const faro = { ambra: 1, rame: 1, miele: 1 };
  it('cede solo ciò che non serve alla costruzione', () => {
    const w = waysToGet(bag({ ambra: 1, rame: 1, lino: 2 }), faro, rates, bank, 0);
    expect(w).toEqual([{ kind: 'offerta', give: bag({ lino: 1 }), get: bag({ miele: 1 }) }]);
  });
  it('propone soffi e deposito quando bastano', () => {
    const w = waysToGet(bag({ ambra: 1, rame: 4 }), faro, rates, bank, 3);
    expect(w.map((x) => x.kind)).toEqual(['soffio', 'deposito', 'offerta']);
    expect(w[1]).toMatchObject({ give: 'rame', n: 3, get: 'miele' });
  });
  it('tace se non manca nulla o non c’è niente da cedere', () => {
    expect(waysToGet(bag(faro), faro, rates, bank, 3)).toEqual([]);
    expect(waysToGet(bag({ ambra: 1 }), faro, rates, bank, 0)).toEqual([]);
  });
});
