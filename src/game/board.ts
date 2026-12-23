import { RES, type Board, type MapId, type Edge, type Hex, type Res, type Terrain, type Vertex } from './types';
import { rand, randInt, shuffle, type HasRng } from './rng';

/** Isole per numero di giocatori: circa 7,5 a testa, così resta spazio per crescere anche in tanti. */
const SIZE: Record<number, number> = { 2: 19, 3: 25, 4: 32, 5: 39, 6: 46, 7: 53, 8: 60, 9: 67, 10: 75 };
export const islandCount = (players: number) => SIZE[Math.min(10, Math.max(2, players))];

const DIRS = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]];
const key = (q: number, r: number) => q + ',' + r;
const center = (q: number, r: number) => ({ x: Math.sqrt(3) * (q + r / 2), y: 1.5 * r });
/** Probabilità di un numero in trentaseiesimi. */
export const pips = (n: number) => (n < 2 || n === 7 ? 0 : 6 - Math.abs(7 - n));

type Cell = [number, number];
const hexDist = (a: Cell, b: Cell) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[0] + a[1] - b[0] - b[1]));

/** Allarga una terra dal centro scegliendo ogni volta la casella confinante col punteggio più basso: resta sempre unita. */
function grow(n: number, score: (x: number, y: number, k: string) => number, from: Cell = [0, 0]): Map<string, Cell> {
  const cells = new Map<string, Cell>([[key(...from), from]]);
  while (cells.size < n) {
    let best: Cell | null = null, low = Infinity;
    for (const [q, r] of cells.values()) for (const [dq, dr] of DIRS) {
      const c: Cell = [q + dq, r + dr], k = key(...c);
      if (cells.has(k)) continue;
      const p = center(...c), v = score(p.x, p.y, k);
      if (v < low) { low = v; best = c; }
    }
    cells.set(key(...best!), best!);
  }
  return cells;
}

/** Forme fisse: la sagoma è sempre la stessa e cresce con il numero di giocatori. */
const lobes = (pts: Cell[]) => (x: number, y: number) => Math.min(...pts.map(([a, b]) => Math.hypot(x - a, y - b)));
const SHAPES: Record<Exclude<MapId, 'casuale'>, (n: number) => { from: Cell; score: (x: number, y: number) => number }> = {
  laguna: (n) => {
    const hole = n < 30 ? 1 : 2.4;
    return { from: [n < 30 ? 1 : 2, 0], score: (x, y) => { const d = Math.hypot(x * 0.9, y); return d < hole ? 1e6 : d; } };
  },
  mezzaluna: (n) => {
    const R = Math.sqrt(n) * 0.95;
    return { from: [0, -1], score: (x, y) => (Math.hypot(x, y - R * 0.95) < R * 0.98 ? 1e6 : 0) + Math.hypot(x * 0.8, y + 1) };
  },
  trifoglio: (n) => {
    const R = Math.sqrt(n) * 0.78;
    const f = lobes([[0, -R], [-R * 1.05, R * 0.6], [R * 1.05, R * 0.6]]);
    return { from: [0, 0], score: (x, y) => (Math.hypot(x, y) < 1.8 ? 0 : f(x, y)) };
  },
  stretto: (n) => {
    const R = Math.sqrt(n) * 0.95, f = lobes([[-R, 0], [R, 0]]);
    return { from: [0, 0], score: (x, y) => (Math.abs(y) < 0.5 && Math.abs(x) < R ? 0 : f(x * 0.95, y * 0.9)) };
  },
  serpente: (n) => {
    const L = Math.sqrt(n) * 1.5;
    return { from: [0, 0], score: (x, y) => Math.abs(y - Math.sin((x / L) * Math.PI) * 2.6) + Math.max(0, Math.abs(x) - L) * 2 + Math.abs(x) * 0.12 };
  },
};

export function landShape(map: MapId, n: number, s: HasRng): Map<string, Cell> {
  if (map !== 'casuale') { const { from, score } = SHAPES[map](n); return grow(n, score, from); }
  for (;;) {
    const noise = new Map<string, number>();
    const cells = grow(n, (x, y, k) => {
      if (!noise.has(k)) noise.set(k, rand(s) * 2.4);
      // Più larga che profonda, così riempie bene lo schermo.
      return Math.hypot(x * 0.82, y * 1.1) + noise.get(k)!;
    });
    if (!hasHoles(cells)) return cells;
  }
}

/** Isole lontane sparse attorno alla terra principale, più il mare che le separa. */
function farIsles(s: HasRng, main: Map<string, Cell>, players: number) {
  const land = [...main.values()], isles = new Map<string, Cell>(), count = players <= 4 ? 3 : players <= 7 ? 4 : 6;
  const from = (c: Cell, to: Cell[]) => Math.min(...to.map((d) => hexDist(c, d)));
  const R = 5 + Math.max(...land.map((c) => hexDist(c, [0, 0]))), around: Cell[] = [];
  for (let q = -R; q <= R; q++) for (let r = -R; r <= R; r++) if (Math.abs(q + r) <= R) around.push([q, r]);
  // Solo il mare aperto: le lagune interne restano libere.
  const open = new Set([key(R, 0)]), queue: Cell[] = [[R, 0]], inside = new Set(around.map((c) => key(...c)));
  while (queue.length) for (const [q, r] of [queue.pop()!]) for (const [a, b] of DIRS) {
    const k = key(q + a, r + b);
    if (inside.has(k) && !main.has(k) && !open.has(k)) { open.add(k); queue.push([q + a, r + b]); }
  }
  const room = around.filter((c) => open.has(key(...c)) && [2, 3].includes(from(c, land)));
  const turn = rand(s) * Math.PI * 2;
  for (let i = 0; i < count; i++) {
    const a = turn + (i / count) * Math.PI * 2 + (rand(s) - 0.5) * 0.5, taken = [...isles.values()];
    const free = (c: Cell) => !isles.has(key(...c)) && (!taken.length || from(c, taken) >= 2);
    const angle = (c: Cell) => { const p = center(...c); return Math.abs(Math.atan2(Math.sin(Math.atan2(p.y, p.x) - a), Math.cos(Math.atan2(p.y, p.x) - a))); };
    const seed = room.filter(free).sort((x, y) => angle(x) + (from(x, land) === 3 ? 0.35 : 0) - angle(y) - (from(y, land) === 3 ? 0.35 : 0))[0];
    if (!seed) continue;
    const isle = [seed], size = 2 + randInt(s, 2);
    for (const c of shuffle(s, room.filter((c) => free(c) && hexDist(c, seed) === 1))) if (isle.length < size) isle.push(c);
    for (const c of isle) isles.set(key(...c), c);
  }
  const far = [...isles.values()];
  const sea = around.filter((c) => !main.has(key(...c)) && !isles.has(key(...c)) && (from(c, land) <= 2 || from(c, far) === 1));
  return { far, sea };
}

function hasHoles(cells: Map<string, [number, number]>): boolean {
  const R = 1 + Math.max(...[...cells.values()].map(([q, r]) => Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r))));
  const seen = new Set([key(R, 0)]), queue: [number, number][] = [[R, 0]];
  while (queue.length) {
    const [q, r] = queue.pop()!;
    for (const [dq, dr] of DIRS) {
      const a = q + dq, b = r + dr, k = key(a, b);
      if (Math.max(Math.abs(a), Math.abs(b), Math.abs(a + b)) > R || seen.has(k) || cells.has(k)) continue;
      seen.add(k); queue.push([a, b]);
    }
  }
  return seen.size + cells.size !== 3 * R * (R + 1) + 1;
}

export function makeBoard(s: HasRng, players: number, map: MapId = 'casuale', withSea = false): Board {
  const n = islandCount(players), main = landShape(map, withSea ? Math.round(n * 0.8) : n, s);
  const { far, sea } = withSea ? farIsles(s, main, players) : { far: [], sea: [] };
  const landCells = [...main.values(), ...far];
  const hexes: Hex[] = [...landCells, ...sea].map(([q, r], i) => ({ q, r, ...center(q, r), terrain: i < landCells.length ? 'vortice' : 'mare', num: 0, v: [] }));
  const at = new Map(hexes.map((h, i) => [key(h.q, h.r), i]));
  const near = hexes.map((h) => DIRS.map(([a, b]) => at.get(key(h.q + a, h.r + b))).filter((i) => i !== undefined && i < landCells.length) as number[]);

  // Topologia: angoli e lati condivisi fra esagoni vicini.
  const vertices: Vertex[] = [], edges: Edge[] = [];
  const vAt = new Map<string, number>(), eAt = new Map<string, number>();
  hexes.forEach((h, hi) => {
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 180) * (60 * i - 30), x = h.x + Math.cos(a), y = h.y + Math.sin(a);
      const k = Math.round(x * 100) + ',' + Math.round(y * 100);
      if (!vAt.has(k)) { vAt.set(k, vertices.length); vertices.push({ x, y, hexes: [], edges: [], adj: [], dock: -1 }); }
      const v = vAt.get(k)!;
      vertices[v].hexes.push(hi); h.v.push(v);
    }
    for (let i = 0; i < 6; i++) {
      const a = Math.min(h.v[i], h.v[(i + 1) % 6]), b = Math.max(h.v[i], h.v[(i + 1) % 6]), k = key(a, b);
      if (!eAt.has(k)) {
        eAt.set(k, edges.length);
        vertices[a].edges.push(edges.length); vertices[b].edges.push(edges.length);
        vertices[a].adj.push(b); vertices[b].adj.push(a);
        edges.push({ a, b, x: (vertices[a].x + vertices[b].x) / 2, y: (vertices[a].y + vertices[b].y) / 2, hexes: [] });
      }
      edges[eAt.get(k)!].hexes.push(hi);
    }
  });

  // Terreni: quantità pari, poi scambi casuali che riducono i vicini uguali. Le isole lontane producono sempre.
  const voids = Math.max(1, Math.round(main.size / 22));
  const start = randInt(s, 5);
  const terr: Terrain[] = landCells.map((_, i) => (i < voids ? 'vortice' : RES[(i + start) % 5]));
  shuffle(s, terr);
  for (let i = main.size; i < terr.length; i++) if (terr[i] === 'vortice') {
    const j = terr.findIndex((t, k) => k < main.size && t !== 'vortice');
    [terr[i], terr[j]] = [terr[j], terr[i]];
  }
  const same = (i: number) => near[i].filter((j) => terr[j] === terr[i]).length * (terr[i] === 'vortice' ? 5 : 1) + (terr[i] === 'vortice' && i >= main.size ? 1e4 : 0);
  improve(s, terr, same, 600);
  hexes.forEach((h, i) => (h.terrain = terr[i] ?? 'mare'));

  // Numeri: mai due 6/8 vicini, e il meno possibile numeri uguali vicini.
  const land = terr.map((_, i) => i).filter((i) => terr[i] !== 'vortice');
  const pool = [6, 8, 5, 9, 4, 10, 3, 11, 5, 9, 6, 8, 4, 10, 3, 11, 2, 12];
  const nums: number[] = hexes.map(() => 0);
  shuffle(s, land.map((_, i) => pool[i % pool.length])).forEach((n, i) => (nums[land[i]] = n));
  const hot = (n: number) => n === 6 || n === 8;
  const clash = (i: number) => near[i].reduce((t, j) => t + (hot(nums[i]) && hot(nums[j]) ? 10 : 0) + (nums[i] && nums[i] === nums[j] ? 2 : 0), 0);
  for (let k = 0; k < 40 && land.some((i) => clash(i) > 0); k++) improve(s, nums, clash, 400, land);
  hexes.forEach((h, i) => (h.num = nums[i]));

  return { hexes, vertices, edges, docks: placeDocks(s, vertices, edges, hexes, main.size), far: far.map((_, i) => main.size + i) };
}

function improve<T>(s: HasRng, a: T[], cost: (i: number) => number, tries: number, idx = a.map((_, i) => i)) {
  for (let k = 0; k < tries; k++) {
    const i = idx[randInt(s, idx.length)], j = idx[randInt(s, idx.length)];
    const before = cost(i) + cost(j);
    [a[i], a[j]] = [a[j], a[i]];
    if (cost(i) + cost(j) > before) [a[i], a[j]] = [a[j], a[i]];
  }
}

function placeDocks(s: HasRng, vertices: Vertex[], edges: Edge[], hexes: Hex[], main: number) {
  const mainland = (e: number) => edges[e].hexes.filter((h) => h < main);
  // Il bordo può avere più anelli (una laguna, per esempio): gli scali stanno su quello esterno, il più lungo.
  const coast = new Set(edges.map((_, i) => i).filter((i) => mainland(i).length === 1));
  let ring: number[] = [];
  while (coast.size) {
    const first = coast.values().next().value!, loop = [first];
    coast.delete(first);
    for (let at = edges[first].b; ;) {
      const next = vertices[at].edges.find((e) => coast.has(e));
      if (next === undefined) break;
      coast.delete(next); loop.push(next);
      at = edges[next].a === at ? edges[next].b : edges[next].a;
    }
    if (loop.length > ring.length) ring = loop;
  }
  const count = Math.max(6, Math.floor(ring.length / 4));
  const kinds: (Res | null)[] = [];
  for (let i = 0; i < count; i++) kinds.push(i % 2 === 0 ? RES[(i / 2) % 5] : null);
  shuffle(s, kinds);
  const off = randInt(s, ring.length), docks = [];
  for (let i = 0; i < count; i++) {
    const e = ring[(off + Math.floor((i * ring.length) / count)) % ring.length], { a, b } = edges[e];
    // Uno scalo 2:1 non sta accanto all'isola che produce la stessa risorsa.
    if (kinds[i] === hexes[mainland(e)[0]].terrain) {
      const j = kinds.indexOf(null, i + 1);
      if (j > 0) [kinds[i], kinds[j]] = [kinds[j], kinds[i]];
    }
    vertices[a].dock = vertices[b].dock = docks.length;
    docks.push({ edge: e, res: kinds[i] });
  }
  return docks;
}
