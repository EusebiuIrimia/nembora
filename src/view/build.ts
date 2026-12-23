import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Hex, Terrain, World } from '../game/types';
import { rand, type HasRng } from '../game/rng';

/** Distanza fra il centro di un'isola e i suoi vertici, in unità 3D. */
export const S = 2;
export const TOP = 0;

type G = THREE.BufferGeometry;
const C = new THREE.Color();

/** Colora una geometria per vertice, con una leggera variazione per faccia che dà l'aspetto dipinto. */
export function paint(g: G, color: string, vary = 0, r: () => number = Math.random): G {
  const f = g.index ? g.toNonIndexed() : g;
  const n = f.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 3) {
    C.set(color).offsetHSL((r() - 0.5) * vary * 0.25, 0, (r() - 0.5) * vary);
    for (let j = 0; j < 3; j++) C.toArray(a, (i + j) * 3);
  }
  f.setAttribute('color', new THREE.BufferAttribute(a, 3));
  f.deleteAttribute('uv');
  f.computeVertexNormals();
  return f;
}
const at = (g: G, x: number, y: number, z: number, ry = 0, s = 1) => g.scale(s, s, s).rotateY(ry).translate(x, y, z);
const merge = (parts: G[]) => mergeGeometries(parts)!;

/** Prato e roccia: ogni risorsa ha un colore di fondo ben distinto, riconoscibile da lontano. */
type Ground = Exclude<Terrain, 'mare' | 'ignota'>;
const GROUND: Record<World, Record<Ground, [string, string]>> = {
  nembora: {
    ambra: ['#93a02c', '#7a5138'], rame: ['#cf6a40', '#8a4a34'], lino: ['#7fb2ee', '#5d6a8c'],
    miele: ['#f6c83c', '#8d6236'], cristallo: ['#cdbcf7', '#665c9c'], vortice: ['#a7a294', '#645f63'],
  },
  classica: {
    ambra: ['#3f8f4c', '#6b4a34'], lino: ['#cc6a46', '#8a4632'], miele: ['#a9dc62', '#7d6248'],
    rame: ['#efbe3c', '#8d6236'], cristallo: ['#aab4c4', '#5e6678'], vortice: ['#c9b795', '#7a6a58'],
  },
};

/** Roccia sospesa: bordo esagonale irregolare che si assottiglia verso il basso. */
function rock(t: Ground, w: World, r: () => number): G[] {
  const [grass, stone] = GROUND[w][t], R = S * 0.86, pos: number[] = [], top: number[] = [];
  const N = 18, rim: THREE.Vector3[][] = [];
  const depth = 1.5 + r() * 0.7;
  const layers = [[1, 0], [1.02, -0.16], [0.84, -0.5], [0.52, -depth * 0.66], [0.2, -depth]];
  layers.forEach(([k, y], l) => {
    const ring: THREE.Vector3[] = [];
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2 + Math.PI / 6;
      // Distanza dal centro al bordo dell'esagono in questa direzione, smussata.
      const m = ((a - Math.PI / 6) % (Math.PI / 3)) - Math.PI / 6;
      const hexR = (Math.cos(Math.PI / 6) / Math.cos(m)) * 0.75 + 0.25 * 0.95;
      const q = R * hexR * k * (1 + (r() - 0.5) * (l < 2 ? 0.035 : 0.26));
      ring.push(new THREE.Vector3(Math.cos(a) * q, y + (l > 1 ? (r() - 0.5) * 0.28 : 0), Math.sin(a) * q));
    }
    rim.push(ring);
  });
  const tri = (o: number[], ...v: THREE.Vector3[]) => v.forEach((p) => o.push(p.x, p.y, p.z));
  const mid = new THREE.Vector3(0, 0.06, 0);
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    tri(top, mid, rim[0][j], rim[0][i]);
    tri(top, rim[0][i], rim[0][j], rim[1][j]); tri(top, rim[0][i], rim[1][j], rim[1][i]);
    for (let l = 1; l < rim.length - 1; l++) { tri(pos, rim[l][i], rim[l][j], rim[l + 1][j]); tri(pos, rim[l][i], rim[l + 1][j], rim[l + 1][i]); }
    tri(pos, rim.at(-1)![i], rim.at(-1)![j], new THREE.Vector3(0, -depth - 0.45, 0));
  }
  const geo = (p: number[]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals(); return g; };
  return [paint(geo(top), grass, 0.05, r), paint(geo(pos), stone, 0.1, r)];
}

const cone = (r: number, h: number, n = 7) => new THREE.ConeGeometry(r, h, n).translate(0, h / 2, 0);
const cyl = (a: number, b: number, h: number, n = 8) => new THREE.CylinderGeometry(a, b, h, n).translate(0, h / 2, 0);

/** Punti sparsi sull'isola, lasciando libero il centro per il numero. */
function scatter(n: number, r: () => number, min = 0.72, max = 1.42, gap = 0.34): [number, number][] {
  const out: [number, number][] = [];
  for (let k = 0; k < n * 30 && out.length < n; k++) {
    const a = r() * Math.PI * 2, d = min + r() * (max - min), x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (out.every(([u, v]) => Math.hypot(u - x, v - z) > gap)) out.push([x, z]);
  }
  return out;
}

type Props = Record<Ground, (r: () => number) => G[]>;
const PROPS: Props = {
  ambra: (r) => scatter(13, r).flatMap(([x, z]) => {
    const s = 0.75 + r() * 0.6, c = ['#f2952b', '#e2701f', '#f7b63c'][Math.floor(r() * 3)];
    return [
      at(paint(cyl(0.035, 0.055, 0.3, 5), '#6b4128'), x, 0, z, 0, s),
      at(paint(new THREE.IcosahedronGeometry(0.21, 0).scale(1, 1.15, 1).translate(0, 0.44, 0), c, 0.09, r), x, 0, z, r() * 6, s),
      at(paint(new THREE.IcosahedronGeometry(0.14, 0).translate(0.08, 0.64, 0.03), c, 0.09, r), x, 0, z, r() * 6, s),
    ];
  }),
  rame: (r) => [
    ...scatter(5, r, 0.9, 1.25, 0.6).flatMap(([x, z]) => {
      const s = 0.8 + r() * 0.5, a = r() * 6;
      return [0, 1, 2].map((i) => at(paint(cyl(0.3 - i * 0.09, 0.36 - i * 0.09, 0.2, 6).translate(0, i * 0.2, 0), ['#b5573a', '#cf7146', '#e79461'][i], 0.05, r), x, 0, z, a + i, s));
    }),
    ...scatter(8, r, 0.75, 1.45, 0.25).map(([x, z]) => at(paint(new THREE.DodecahedronGeometry(0.09, 0), r() < 0.5 ? '#3fae96' : '#f0a070', 0.08, r), x, 0.06, z, r() * 6, 0.8 + r() * 0.7)),
  ],
  lino: (r) => scatter(58, r, 0.68, 1.48, 0.13).flatMap(([x, z]) => {
    const h = 0.2 + r() * 0.12;
    return [at(paint(cyl(0.012, 0.018, h, 3), '#4f9a58'), x, 0, z),
      at(paint(new THREE.OctahedronGeometry(0.06, 0).scale(1, 0.7, 1), r() < 0.8 ? '#5f8df5' : '#c9dcff', 0.08, r), x, h + 0.02, z, r() * 6)];
  }),
  miele: (r) => [
    ...scatter(5, r, 0.88, 1.2, 0.62).flatMap(([x, z]) => {
      const s = 0.85 + r() * 0.4;
      return [0.2, 0.22, 0.18, 0.11].map((q, i) => at(paint(new THREE.SphereGeometry(q, 9, 5).scale(1, 0.5, 1).translate(0, 0.09 + i * 0.12, 0), i % 2 ? '#e9a22c' : '#d1851b', 0.04, r), x, 0, z, 0, s))
        .concat(at(paint(new THREE.CircleGeometry(0.05, 8).translate(0, 0.13, 0.225), '#4a2b10'), x, 0, z, Math.atan2(-x, -z), s));
    }),
    ...scatter(26, r, 0.7, 1.48, 0.15).map(([x, z]) => at(paint(new THREE.OctahedronGeometry(0.05, 0), r() < 0.5 ? '#ffffff' : '#f2743c', 0.05, r), x, 0.06, z)),
  ],
  cristallo: (r) => [
    ...scatter(4, r, 1.0, 1.2, 0.75).flatMap(([x, z]) => {
      const h = 0.75 + r() * 0.5, a = r() * 6;
      return [at(paint(cone(0.4, h, 6), '#7f8cbc', 0.08, r), x, -0.02, z, a), at(paint(cone(0.19, h * 0.46, 6), '#ffffff', 0.03, r), x, h * 0.56, z, a)];
    }),
    ...scatter(11, r, 0.72, 1.45, 0.25).map(([x, z]) => at(
      paint(new THREE.OctahedronGeometry(0.1, 0).scale(1, 2.5, 1).rotateZ((r() - 0.5) * 0.7), ['#6fe3f2', '#b48cff', '#8fb6ff'][Math.floor(r() * 3)], 0.12, r), x, 0.14, z, r() * 6, 0.7 + r() * 0.8)),
  ],
  vortice: (r) => Array.from({ length: 9 }, (_, i) => {
    const a = (i / 9) * Math.PI * 2, h = i % 4 === 3 ? 0.2 : 0.55 + r() * 0.4;
    return at(paint(new THREE.BoxGeometry(0.2, h, 0.16).translate(0, h / 2, 0).rotateZ((r() - 0.5) * 0.16), '#c9c3b2', 0.07, r), Math.cos(a) * 1.12, 0, Math.sin(a) * 1.12, -a);
  }),
};

/** Modalità classica: pini, fornaci, pecore, grano e picchi, sempre su isole sospese. */
const CLASSIC: Props = {
  ambra: (r) => scatter(15, r, 0.74, 1.42, 0.32).flatMap(([x, z]) => {
    const s = 0.85 + r() * 0.6, c = ['#1f6b3a', '#2d8247', '#3b9450'][Math.floor(r() * 3)];
    return [at(paint(cyl(0.04, 0.055, 0.16, 5), '#6b4128'), x, 0, z, 0, s),
      ...[0, 1, 2].map((i) => at(paint(cone(0.22 - i * 0.05, 0.27, 7).translate(0, 0.13 + i * 0.16, 0), c, 0.07, r), x, 0, z, i, s))];
  }),
  lino: (r) => [
    ...scatter(3, r, 1.0, 1.15, 0.9).flatMap(([x, z]) => {
      const a = Math.atan2(-x, -z);
      return [at(paint(new THREE.SphereGeometry(0.3, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), '#a8452a', 0.09, r), x, 0, z, a),
        at(paint(new THREE.CircleGeometry(0.11, 10, 0, Math.PI).translate(0, 0.02, 0.305), '#ffb347'), x, 0, z, a),
        at(paint(cyl(0.05, 0.07, 0.34, 6).translate(0.08, 0.2, -0.05), '#7c3521', 0.05, r), x, 0, z, a)];
    }),
    ...scatter(7, r, 0.78, 1.42, 0.36).flatMap(([x, z]) => {
      const a = r() * 6;
      return [[-0.07, 0], [0.07, 0], [0, 1]].map(([dx, l]) => at(paint(new THREE.BoxGeometry(0.13, 0.07, 0.1).translate(dx, 0.035 + l * 0.075, 0), '#e0764c', 0.1, r), x, 0, z, a, 1.15));
    }),
  ],
  miele: (r) => [
    ...scatter(7, r, 0.82, 1.35, 0.5).flatMap(([x, z]) => {
      const a = r() * 6, s = 0.95 + r() * 0.35;
      return [
        ...[[0, 0.21, 0, 0.15], [0.09, 0.2, 0.03, 0.12], [-0.1, 0.2, -0.02, 0.12], [0, 0.28, 0.02, 0.11]].map(([u, v, w, q]) => at(paint(new THREE.IcosahedronGeometry(q, 1).translate(u, v, w), '#fffaf0', 0.03, r), x, 0, z, a, s)),
        at(paint(new THREE.IcosahedronGeometry(0.075, 1).scale(1.25, 1, 0.9).translate(0.24, 0.25, 0.02), '#4a4150'), x, 0, z, a, s),
        ...[[0.08, 0.06], [0.08, -0.06], [-0.09, 0.06], [-0.09, -0.06]].map(([u, w]) => at(paint(cyl(0.02, 0.02, 0.12, 4).translate(u, 0, w), '#4a4150'), x, 0, z, a, s)),
      ];
    }),
    ...scatter(18, r, 0.7, 1.48, 0.18).map(([x, z]) => at(paint(cone(0.045, 0.12, 4), '#76b73c', 0.08, r), x, 0, z)),
  ],
  rame: (r) => scatter(72, r, 0.68, 1.48, 0.115).flatMap(([x, z]) => {
    const h = 0.22 + r() * 0.1;
    return [at(paint(cyl(0.012, 0.016, h, 3), '#c98f22'), x, 0, z),
      at(paint(new THREE.OctahedronGeometry(0.05, 0).scale(0.8, 2.1, 0.8), '#f9d763', 0.09, r), x, h + 0.05, z, r() * 6)];
  }),
  cristallo: (r) => [
    ...scatter(5, r, 0.95, 1.2, 0.62).flatMap(([x, z]) => {
      const h = 0.6 + r() * 0.55, a = r() * 6;
      return [at(paint(cone(0.37, h, 5), '#7a869b', 0.1, r), x, -0.02, z, a), at(paint(cone(0.24, h * 0.62, 5), '#93a0b5', 0.08, r), x + 0.2, -0.02, z + 0.08, a + 1)];
    }),
    ...scatter(10, r, 0.72, 1.45, 0.27).map(([x, z]) => at(paint(new THREE.DodecahedronGeometry(0.1, 0), '#8590a3', 0.12, r), x, 0.05, z, r() * 6, 0.7 + r() * 0.7)),
  ],
  vortice: PROPS.vortice,
};

/** Terra ferma della modalità classica: esagoni accostati, con una riva di sabbia che scende in acqua. */
function shore(t: Ground, r: () => number): G[] {
  const [grass] = GROUND.classica[t], hex = (k: number, y: number) => Array.from({ length: 6 }, (_, i) => {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    return new THREE.Vector3(Math.cos(a) * S * k, y, Math.sin(a) * S * k);
  });
  const make = (rings: THREE.Vector3[][], cap: boolean) => {
    const p: number[] = [], tri = (...v: THREE.Vector3[]) => v.forEach((q) => p.push(q.x, q.y, q.z)), mid = new THREE.Vector3(0, 0.05, 0);
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6;
      if (cap) tri(mid, rings[0][j], rings[0][i]);
      for (let l = 0; l < rings.length - 1; l++) { tri(rings[l][i], rings[l][j], rings[l + 1][j]); tri(rings[l][i], rings[l + 1][j], rings[l + 1][i]); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals();
    return g;
  };
  return [paint(make([hex(0.9, 0.02), hex(1, 0)], true), grass, 0.04, r), paint(make([hex(1, 0), hex(1.1, -0.16), hex(1.24, -0.55)], false), '#ecd6a2', 0.05, r)];
}

export function islandGeometry(h: Hex, i: number, w: World): G {
  if (h.terrain === 'mare' || h.terrain === 'ignota') return fogGeometry(i);
  const s: HasRng = { rng: i * 7919 + h.q * 131 + h.r * 17 + 5 }, r = () => rand(s);
  return merge([...(w === 'classica' ? shore(h.terrain, r) : rock(h.terrain, w, r)), ...(w === 'classica' ? CLASSIC : PROPS)[h.terrain](r)]);
}

/** Pietra sospesa su cui sorgono fari e osservatori. */
export const stoneGeometry = () => merge([
  paint(new THREE.CylinderGeometry(0.27, 0.23, 0.1, 9), '#cfc7b4', 0.06),
  paint(new THREE.ConeGeometry(0.22, 0.42, 7).rotateX(Math.PI).translate(0, -0.25, 0), '#8d8379', 0.08),
]);

export function faroGeometry(color: string): G {
  const w = '#fff6e4';
  return merge([
    paint(cyl(0.21, 0.24, 0.1, 10), '#a89d8a', 0.04),
    ...[0, 1, 2, 3].map((i) => paint(cyl(0.165 - i * 0.02, 0.185 - i * 0.02, 0.16, 10).translate(0, 0.1 + i * 0.16, 0), i % 2 ? w : color, 0.02)),
    paint(cyl(0.16, 0.13, 0.04, 10).translate(0, 0.74, 0), '#3b3f52'),
    paint(cone(0.15, 0.16, 10).translate(0, 0.92, 0), color, 0.03),
  ]);
}
export function osservatorioGeometry(color: string): G {
  return merge([
    paint(cyl(0.32, 0.35, 0.12, 12), '#a89d8a', 0.04),
    paint(cyl(0.27, 0.3, 0.42, 12).translate(0, 0.12, 0), '#fff6e4', 0.02),
    paint(cyl(0.31, 0.31, 0.08, 12).translate(0, 0.54, 0), color),
    paint(new THREE.SphereGeometry(0.29, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.62, 0), color, 0.04),
    paint(cyl(0.055, 0.075, 0.5, 8).rotateX(0.85).translate(0, 0.72, 0.06), '#e9c46a', 0.03),
    paint(new THREE.TorusGeometry(0.42, 0.022, 6, 28).rotateX(1.25).translate(0, 0.78, 0), '#e9c46a'),
  ]);
}
/** Lampada: geometria a parte perché brilla di luce propria. */
export const lampGeometry = () => new THREE.CylinderGeometry(0.085, 0.085, 0.14, 8).translate(0, 0.85, 0);

/** Ponte sospeso ad arco, lungo l'asse X e centrato nell'origine. */
export function ponteGeometry(color: string): G {
  const L = S - 0.42, parts: G[] = [], n = 9;
  const y = (t: number) => 0.13 + Math.sin(t * Math.PI) * 0.13;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, slope = Math.cos(t * Math.PI) * 0.13 * Math.PI / L;
    parts.push(paint(new THREE.BoxGeometry(L / n - 0.025, 0.05, 0.27).rotateZ(Math.atan(slope)).translate((t - 0.5) * L, y(t), 0), color, 0.05));
  }
  for (const z of [-0.14, 0.14]) {
    const pts = Array.from({ length: 9 }, (_, i) => new THREE.Vector3((i / 8 - 0.5) * L, y(i / 8) + 0.15, z));
    parts.push(paint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 14, 0.02, 5), color, 0.02));
    for (const t of [0, 0.5, 1]) parts.push(paint(cyl(0.024, 0.024, 0.2, 5).translate((t - 0.5) * L, y(t) - 0.02, z), '#fff6e4'));
  }
  return merge(parts);
}

/** Mongolfiera degli scali commerciali. */
export function balloonGeometry(color: string): G {
  const parts: G[] = [];
  for (let i = 0; i < 10; i++) {
    parts.push(paint(new THREE.SphereGeometry(0.42, 2, 10, (i / 10) * Math.PI * 2, Math.PI / 5).scale(1, 1.12, 1).translate(0, 1.0, 0), i % 2 ? '#fff6e4' : color, 0.015));
  }
  parts.push(paint(new THREE.BoxGeometry(0.2, 0.14, 0.2).translate(0, 0.22, 0), '#9a6a3c', 0.05));
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) parts.push(paint(cyl(0.008, 0.008, 0.34, 3).translate(x * 0.09, 0.28, z * 0.09), '#6b4128'));
  return merge(parts);
}

export function stormGeometry(): G {
  const parts: G[] = [];
  for (let i = 0; i < 16; i++) {
    const a = i * 2.4, d = 0.12 + (i / 16) * 0.85, s = 0.42 - (i / 16) * 0.2;
    parts.push(paint(new THREE.IcosahedronGeometry(s, 1).scale(1, 0.72, 1).translate(Math.cos(a) * d, Math.sin(i * 1.7) * 0.1, Math.sin(a) * d), i % 3 ? '#4a4668' : '#6b6590', 0.05));
  }
  return merge(parts);
}

/** Banco di nebbia che copre un'isola non ancora scoperta. */
function fogGeometry(i: number): G {
  const s: HasRng = { rng: i * 311 + 9 }, r = () => rand(s);
  return merge(Array.from({ length: 15 }, () => {
    const a = r() * 6.3, d = Math.sqrt(r()) * 1.15, q = 0.42 + r() * 0.3;
    return paint(new THREE.IcosahedronGeometry(q, 1).scale(1, 0.62, 1).translate(Math.cos(a) * d, 0.05 + r() * 0.2, Math.sin(a) * d), r() < 0.7 ? '#ffffff' : '#dfe6f5', 0.03, r);
  }));
}

const WALL = '#f3e6cb', BEAM = '#6a4428', STONE = '#b9b2a6';
const roof = (w: number, h: number, d: number, color: string) => {
  const sh = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, h)]);
  return paint(new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: false }).translate(0, 0, -d / 2), color, 0.06);
};
const box = (w: number, h: number, d: number, color: string, vary = 0.03) => paint(new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), color, vary);
const flag = (color: string, y: number, x = 0, z = 0): G[] => [
  paint(cyl(0.012, 0.012, 0.3, 4).translate(x, y, z), BEAM), paint(new THREE.BoxGeometry(0.17, 0.1, 0.015).translate(x + 0.09, y + 0.24, z), color)];

/** Borgo: tre case a graticcio attorno a una piazzetta, con i tetti del colore del giocatore. */
export function borgoGeometry(color: string): G {
  const house = (x: number, z: number, ry: number, k: number) => [
    box(0.24, 0.2, 0.3, WALL), ...[-0.12, 0.12].map((u) => box(0.025, 0.2, 0.31, BEAM).translate(u, 0, 0)), box(0.25, 0.025, 0.31, BEAM).translate(0, 0.17, 0),
    roof(0.34, 0.2, 0.36, color).translate(0, 0.2, 0), box(0.05, 0.16, 0.05, STONE).translate(0.08, 0.28, 0.08),
  ].map((g) => at(g, x, 0.04, z, ry, k));
  return merge([paint(cyl(0.42, 0.45, 0.05, 12), '#d9cba9', 0.05), ...house(-0.15, -0.1, 0.3, 1.1), ...house(0.18, 0.02, -1.1, 0.95), ...house(-0.05, 0.22, 1.5, 0.8), ...flag(color, 0.05, 0.02, 0.02)]).scale(1.22, 1.22, 1.22);
}
/** Castello: mura, quattro torri e un mastio con lo stendardo. */
export function castelloGeometry(color: string): G {
  const parts: G[] = [paint(cyl(0.5, 0.54, 0.06, 12), '#cdbf9f', 0.05)];
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    parts.push(paint(cyl(0.11, 0.125, 0.46, 9).translate(x * 0.3, 0.05, z * 0.3), STONE, 0.07), paint(cone(0.155, 0.24, 9).translate(x * 0.3, 0.51, z * 0.3), color, 0.05));
  }
  for (const k of [-0.3, 0.3]) {
    parts.push(box(0.5, 0.28, 0.08, STONE, 0.07).translate(0, 0.05, k), box(0.08, 0.28, 0.5, STONE, 0.07).translate(k, 0.05, 0));
    for (const u of [-0.14, 0, 0.14]) parts.push(box(0.07, 0.07, 0.09, '#cbc4b7').translate(u, 0.33, k));
  }
  parts.push(box(0.14, 0.18, 0.09, BEAM).translate(0, 0.05, 0.305), box(0.27, 0.62, 0.27, '#cbc4b7', 0.06).translate(0, 0.05, 0));
  parts.push(paint(new THREE.ConeGeometry(0.25, 0.26, 4).rotateY(Math.PI / 4).translate(0, 0.8, 0), color, 0.05), ...flag(color, 0.9));
  return merge(parts).scale(1.1, 1.1, 1.1);
}
/** Strada lastricata: selciato chiaro fra due cordoli del colore del giocatore. */
export function stradaGeometry(color: string): G {
  const L = S - 0.5, parts: G[] = [paint(new THREE.BoxGeometry(L, 0.08, 0.42).translate(0, 0.045, 0), color, 0.02)];
  for (let i = 0; i < 9; i++) for (const z of [-0.06, 0.06]) {
    parts.push(paint(new THREE.BoxGeometry(L / 9 - 0.03, 0.05, 0.085).translate(((i + (z > 0 ? 0.62 : 0.38)) / 9 - 0.5) * L, 0.08, z), '#efe4cc', 0.12));
  }
  for (const u of [-0.5, 0.5]) for (const z of [-0.19, 0.19]) parts.push(paint(cyl(0.035, 0.045, 0.2, 6).translate(u * L, 0, z), color));
  return merge(parts);
}

const hull = (L: number, w: number, h: number, color: string) => {
  const p = new THREE.CylinderGeometry(w, w * 0.45, h, 12).scale(L / (2 * w), 1, 1).translate(0, h / 2, 0);
  return paint(p, color, 0.08);
};
/** Cocca medievale con la vela gonfia. */
export function naveGeometry(color: string, scale = 1): G {
  const sail = new THREE.SphereGeometry(0.34, 10, 6, -0.75, 1.5, 0.75, 1.5).scale(0.55, 1.05, 1).rotateY(Math.PI / 2 - 0.3).translate(-0.04, 0.52, 0);
  return merge([
    hull(1.15, 0.2, 0.2, '#8a5a34'), hull(1.2, 0.215, 0.045, color).translate(0, 0.19, 0), box(0.26, 0.14, 0.28, '#a06c40', 0.06).translate(-0.4, 0.2, 0),
    paint(cyl(0.02, 0.028, 0.85, 6).translate(0.02, 0.15, 0), BEAM), paint(sail, color, 0.03), paint(sail.clone().scale(-1, 1, 1), color, 0.03), ...flag(color, 0.88, 0.02),
  ]).scale(scale, scale, scale);
}
/** Aeronave: involucro a spicchi e navicella di rame. */
export function aeronaveGeometry(color: string): G {
  const parts: G[] = [];
  for (let i = 0; i < 10; i++) parts.push(paint(new THREE.SphereGeometry(0.25, 2, 10, (i / 10) * Math.PI * 2, Math.PI / 5).rotateZ(Math.PI / 2).scale(2.5, 1, 1).translate(0, 0.62, 0), i % 2 ? '#fff6e4' : color, 0.015));
  parts.push(hull(0.6, 0.11, 0.14, '#b5673f').translate(0, 0.12, 0));
  for (const x of [-0.18, 0.18]) for (const z of [-0.08, 0.08]) parts.push(paint(cyl(0.01, 0.01, 0.24, 3).translate(x, 0.24, z), BEAM));
  for (const a of [0, Math.PI / 2]) parts.push(paint(new THREE.BoxGeometry(0.2, 0.36, 0.02).rotateX(a).translate(-0.56, 0.62, 0), color));
  return merge(parts);
}
/** Molo con una nave mercantile: è lo scalo della modalità classica. */
export const moloGeometry = (color: string) => naveGeometry(color, 1.05);
export const piazzaGeometry = () => paint(new THREE.CylinderGeometry(0.2, 0.24, 0.07, 9), '#ddcfae', 0.08);
