import { RES, type Board, type Edge, type Hex, type Res, type Terrain, type Vertex } from './types';
import { rand, randInt, shuffle, type HasRng } from './rng';

/** Isole per numero di giocatori: circa 5 a testa quando si è in tanti, un po' di più in pochi. */
const SIZE: Record<number, number> = { 2: 16, 3: 19, 4: 23, 5: 28, 6: 32, 7: 37, 8: 42, 9: 47, 10: 52 };
export const islandCount = (players: number) => SIZE[Math.min(10, Math.max(2, players))];

const DIRS = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]];
const key = (q: number, r: number) => q + ',' + r;
const center = (q: number, r: number) => ({ x: Math.sqrt(3) * (q + r / 2), y: 1.5 * r });
/** Probabilità di un numero in trentaseiesimi. */
export const pips = (n: number) => (n < 2 || n === 7 ? 0 : 6 - Math.abs(7 - n));

function growShape(s: HasRng, n: number): [number, number][] {
  for (;;) {
    const cells = new Map<string, [number, number]>([['0,0', [0, 0]]]);
    const noise = new Map<string, number>();
    while (cells.size < n) {
      let best: [number, number] | null = null, score = Infinity;
      for (const [q, r] of cells.values()) for (const [dq, dr] of DIRS) {
        const c: [number, number] = [q + dq, r + dr], k = key(...c);
        if (cells.has(k)) continue;
        if (!noise.has(k)) noise.set(k, rand(s) * 2.4);
        const p = center(...c);
        // Più larga che profonda, così riempie bene lo schermo.
        const v = Math.hypot(p.x * 0.82, p.y * 1.1) + noise.get(k)!;
        if (v < score) { score = v; best = c; }
      }
      cells.set(key(...best!), best!);
    }
    if (!hasHoles(cells)) return [...cells.values()];
  }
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

export function makeBoard(s: HasRng, players: number): Board {
  const shape = growShape(s, islandCount(players));
  const hexes: Hex[] = shape.map(([q, r]) => ({ q, r, ...center(q, r), terrain: 'vortice', num: 0, v: [] }));
  const at = new Map(hexes.map((h, i) => [key(h.q, h.r), i]));
  const near = hexes.map((h) => DIRS.map(([a, b]) => at.get(key(h.q + a, h.r + b))).filter((i) => i !== undefined));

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

  // Terreni: quantità pari, poi scambi casuali che riducono i vicini uguali.
  const voids = Math.max(1, Math.round(hexes.length / 22));
  const start = randInt(s, 5);
  const terr: Terrain[] = hexes.map((_, i) => (i < voids ? 'vortice' : RES[(i + start) % 5]));
  shuffle(s, terr);
  const same = (i: number) => near[i].filter((j) => terr[j] === terr[i]).length * (terr[i] === 'vortice' ? 5 : 1);
  improve(s, terr, same, 600);
  hexes.forEach((h, i) => (h.terrain = terr[i]));

  // Numeri: mai due 6/8 vicini, e il meno possibile numeri uguali vicini.
  const land = hexes.map((_, i) => i).filter((i) => terr[i] !== 'vortice');
  const pool = [6, 8, 5, 9, 4, 10, 3, 11, 5, 9, 6, 8, 4, 10, 3, 11, 2, 12];
  const nums: number[] = hexes.map(() => 0);
  shuffle(s, land.map((_, i) => pool[i % pool.length])).forEach((n, i) => (nums[land[i]] = n));
  const hot = (n: number) => n === 6 || n === 8;
  const clash = (i: number) => near[i].reduce((t, j) => t + (hot(nums[i]) && hot(nums[j]) ? 10 : 0) + (nums[i] && nums[i] === nums[j] ? 2 : 0), 0);
  for (let k = 0; k < 40 && land.some((i) => clash(i) > 0); k++) improve(s, nums, clash, 400, land);
  hexes.forEach((h, i) => (h.num = nums[i]));

  return { hexes, vertices, edges, docks: placeDocks(s, vertices, edges, hexes) };
}

function improve<T>(s: HasRng, a: T[], cost: (i: number) => number, tries: number, idx = a.map((_, i) => i)) {
  for (let k = 0; k < tries; k++) {
    const i = idx[randInt(s, idx.length)], j = idx[randInt(s, idx.length)];
    const before = cost(i) + cost(j);
    [a[i], a[j]] = [a[j], a[i]];
    if (cost(i) + cost(j) > before) [a[i], a[j]] = [a[j], a[i]];
  }
}

function placeDocks(s: HasRng, vertices: Vertex[], edges: Edge[], hexes: Hex[]) {
  const coast = edges.map((_, i) => i).filter((i) => edges[i].hexes.length === 1);
  const ring: number[] = [coast[0]];
  let at = edges[coast[0]].b;
  while (ring.length < coast.length) {
    const next = vertices[at].edges.find((e) => edges[e].hexes.length === 1 && !ring.includes(e))!;
    ring.push(next);
    at = edges[next].a === at ? edges[next].b : edges[next].a;
  }
  const count = Math.max(6, Math.floor(ring.length / 4));
  const kinds: (Res | null)[] = [];
  for (let i = 0; i < count; i++) kinds.push(i % 2 === 0 ? RES[(i / 2) % 5] : null);
  shuffle(s, kinds);
  const off = randInt(s, ring.length), docks = [];
  for (let i = 0; i < count; i++) {
    const e = ring[(off + Math.floor((i * ring.length) / count)) % ring.length], { a, b } = edges[e];
    // Uno scalo 2:1 non sta accanto all'isola che produce la stessa risorsa.
    if (kinds[i] === hexes[edges[e].hexes[0]].terrain) {
      const j = kinds.indexOf(null, i + 1);
      if (j > 0) [kinds[i], kinds[j]] = [kinds[j], kinds[i]];
    }
    vertices[a].dock = vertices[b].dock = docks.length;
    docks.push({ edge: e, res: kinds[i] });
  }
  return docks;
}
