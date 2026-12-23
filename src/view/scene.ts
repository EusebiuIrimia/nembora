import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Board, View } from '../game/types';
import { COLORS } from '../ui/text';
import { RES_COLOR, resPath } from '../ui/icons';
import { balloonGeometry, faroGeometry, islandGeometry, lampGeometry, osservatorioGeometry, ponteGeometry, S, stoneGeometry, stormGeometry } from './build';

export type Pick = { kind: 'v' | 'e' | 'h'; ids: number[] } | null;
export type Quality = 'alta' | 'bassa';

const X = (x: number) => x * S;
const ease = (t: number) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2;

export class BoardScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(38, 1, 0.5, 400);
  private controls: OrbitControls;
  private world = new THREE.Group();
  private sun = new THREE.DirectionalLight('#fff0d0', 3.1);
  private mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, flatShading: true });
  private lampMat = new THREE.MeshBasicMaterial({ color: '#ffe58a' });
  private spotMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, depthTest: false });
  private hitMat = new THREE.MeshBasicMaterial({ visible: false });
  private clouds!: THREE.ShaderMaterial;
  private board: Board | null = null;
  private pieces = new Map<string, THREE.Object3D>();
  private tokens: THREE.Sprite[] = [];
  private balloons: THREE.Object3D[] = [];
  private storm = new THREE.Group();
  private bolt = new THREE.PointLight('#cdbbff', 0, 9);
  private spots = new THREE.Group();
  private hits: THREE.Mesh[] = [];
  private grow: { o: THREE.Object3D; t: number }[] = [];
  private glow = new Map<number, number>();
  private stormTo = new THREE.Vector3();
  private clock = new THREE.Timer();
  private frame = 0;
  private down = { x: 0, y: 0 };
  private hover: THREE.Mesh | null = null;
  private geo = new Map<string, THREE.BufferGeometry>();
  onPick: (kind: 'v' | 'e' | 'h', id: number) => void = () => {};

  constructor(private canvas: HTMLCanvasElement, quality: Quality, private calm: boolean) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality === 'alta', powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, quality === 'alta' ? 2 : 1));
    this.renderer.shadowMap.enabled = quality === 'alta';
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;

    this.scene.add(new THREE.HemisphereLight('#cfeaff', '#e8a98c', 1.7), this.sun, this.sun.target, this.world);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.04;
    this.makeSky();

    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.08, minPolarAngle: 0.15, maxPolarAngle: 1.12, zoomToCursor: true, screenSpacePanning: false });
    this.controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };

    const storm = new THREE.Mesh(stormGeometry(), this.mat);
    storm.castShadow = true;
    this.storm.add(storm, this.bolt);
    this.bolt.position.y = -0.4;

    canvas.addEventListener('pointerdown', (e) => (this.down = { x: e.clientX, y: e.clientY }));
    canvas.addEventListener('pointerup', (e) => {
      if (Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 8) return;
      const m = this.hit(e);
      if (m) this.onPick(m.userData.kind, m.userData.id);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.hover = this.hit(e);
      canvas.style.cursor = this.hover ? 'pointer' : '';
    });
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement!);
    this.resize();
    const loop = () => { this.frame = requestAnimationFrame(loop); this.render(); };
    loop();
  }

  dispose() { cancelAnimationFrame(this.frame); this.controls.dispose(); this.renderer.dispose(); }

  private hit(e: PointerEvent): THREE.Mesh | null {
    if (!this.hits.length) return null;
    const r = this.canvas.getBoundingClientRect(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera);
    return (ray.intersectObjects(this.hits)[0]?.object as THREE.Mesh) ?? null;
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas.parentElement!;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.fit();
  }

  /** Inquadra tutto l'arcipelago nella parte di schermo lasciata libera dai pannelli. */
  fit() {
    const { clientWidth: w, clientHeight: h } = this.canvas.parentElement!;
    if (!this.board || !w || !h) return;
    const wide = w > 1000;
    const free = wide ? { l: 235, r: 235, t: 66, b: 160 } : { l: 6, r: 52, t: 112, b: 200 };
    const fw = Math.max(120, w - free.l - free.r), fh = Math.max(120, h - free.t - free.b);
    const pts = [...this.board.vertices.map((v) => new THREE.Vector3(X(v.x), 0, X(v.y))),
      ...this.balloons.flatMap((o) => [new THREE.Vector3(o.position.x, 1.5, o.position.z), new THREE.Vector3(o.position.x, -0.3, o.position.z + 0.5)])];
    const box = new THREE.Box3().setFromPoints(pts), c = box.getCenter(new THREE.Vector3()).setY(0), size = box.getSize(new THREE.Vector3());
    // Sugli schermi stretti la mappa si guarda dal lato corto, così resta grande.
    const turned = fw < fh !== size.x < size.z, tilt = 0.62;
    const dir = new THREE.Vector3(turned ? Math.sin(tilt) : 0, Math.cos(tilt), turned ? 0 : Math.sin(tilt));
    this.camera.setViewOffset(w, h, (free.r - free.l) / 2, (free.b - free.t) / 2, w, h);
    const spread = (dist: number) => {
      this.camera.position.copy(c).addScaledVector(dir, dist);
      this.camera.lookAt(c); this.camera.updateMatrixWorld();
      const q = pts.map((v) => v.clone().project(this.camera));
      const xs = q.map((v) => (v.x + 1) * w / 2), ys = q.map((v) => (1 - v.y) * h / 2);
      return { l: Math.min(...xs), r: Math.max(...xs), t: Math.min(...ys), b: Math.max(...ys) };
    };
    let lo = 5, hi = 220;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2, s = spread(mid);
      if (s.r - s.l <= fw && s.b - s.t <= fh) hi = mid; else lo = mid;
    }
    // La prospettiva sposta il centro visivo: si corregge spostando la finestra.
    const s = spread(hi);
    this.camera.setViewOffset(w, h, (free.r - free.l) / 2 + (s.l + s.r) / 2 - (free.l + w - free.r) / 2, (free.b - free.t) / 2 + (s.t + s.b) / 2 - (free.t + h - free.b) / 2, w, h);
    this.controls.target.copy(c);
    this.controls.minDistance = 6; this.controls.maxDistance = hi * 1.4;
    this.controls.update();
    const r = Math.max(size.x, size.z) / 2 + 2, cam = this.sun.shadow.camera;
    this.sun.target.position.copy(c);
    this.sun.position.set(c.x - r * 0.9, r * 1.5, c.z - r * 0.7);
    Object.assign(cam, { left: -r, right: r, top: r, bottom: -r, near: 1, far: r * 5 });
    cam.updateProjectionMatrix();
    this.renderer.shadowMap.needsUpdate = true;
  }

  private makeSky() {
    const noise = `
      float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
        return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*n(p);p=p*2.03+7.1;a*=.5;}return s;}`;
    this.clouds = new THREE.ShaderMaterial({
      uniforms: { t: { value: 0 } }, depthWrite: false, fog: false,
      vertexShader: 'varying vec3 w;void main(){w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}',
      fragmentShader: `uniform float t;varying vec3 w;${noise}
        void main(){
          vec2 p=w.xz*.052;float q=fbm(p+t*.012);
          float c=fbm(p*1.6+q*1.7+vec2(t*.018,-t*.008));
          float l=fbm(p*1.6+q*1.7+vec2(t*.018,-t*.008)+vec2(-.12,-.1));
          float m=smoothstep(.34,.66,c);
          vec3 sea=mix(vec3(.10,.42,.56),vec3(.16,.60,.66),q);
          vec3 cl=mix(vec3(.93,.66,.60),vec3(1.,.95,.86),clamp(.55+(c-l)*4.5,0.,1.));
          vec3 col=mix(sea,cl,m*.94);
          float d=smoothstep(40.,150.,length(w.xz));
          col=mix(col,vec3(1.,.80,.62),d);
          gl_FragColor=vec4(col,1.);
          #include <colorspace_fragment>
        }`,
    });
    const sea = new THREE.Mesh(new THREE.CircleGeometry(190, 48).rotateX(-Math.PI / 2), this.clouds);
    sea.position.y = -9; sea.renderOrder = -2;
    this.scene.add(sea);
    this.scene.background = new THREE.Color('#ffd0a0');
  }

  private g(key: string, make: () => THREE.BufferGeometry) {
    if (!this.geo.has(key)) this.geo.set(key, make());
    return this.geo.get(key)!;
  }
  private mesh(g: THREE.BufferGeometry, m: THREE.Material = this.mat) {
    const o = new THREE.Mesh(g, m);
    o.castShadow = o.receiveShadow = m === this.mat;
    return o;
  }

  setBoard(b: Board) {
    this.board = b;
    this.world.clear(); this.pieces.clear(); this.tokens = []; this.balloons = []; this.grow = [];
    b.hexes.forEach((h, i) => {
      const o = this.mesh(islandGeometry(h, i));
      o.position.set(X(h.x), TOP_OFFSET(i), X(h.y));
      this.world.add(o);
      if (h.num) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: numberTexture(h.num), transparent: true }));
        s.position.set(X(h.x), 0.62, X(h.y)); s.scale.setScalar(1.02); s.userData.hex = i;
        this.tokens.push(s); this.world.add(s);
      }
    });
    const stones = new THREE.InstancedMesh(stoneGeometry(), this.mat, b.vertices.length), m = new THREE.Matrix4();
    b.vertices.forEach((v, i) => stones.setMatrixAt(i, m.makeRotationY(i).setPosition(X(v.x), -0.03, X(v.y))));
    stones.receiveShadow = stones.castShadow = true;
    this.world.add(stones);

    b.docks.forEach((d, i) => {
      const e = b.edges[d.edge], h = b.hexes[e.hexes[0]], dir = new THREE.Vector3(e.x - h.x, 0, e.y - h.y).normalize();
      const g = new THREE.Group(), color = d.res ? RES_COLOR[d.res] : '#e4573d';
      g.add(this.mesh(this.g('b' + color, () => balloonGeometry(color))));
      const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: dockTexture(d.res), transparent: true }));
      label.position.set(0, 0.1, 0.5); label.scale.set(1.6, 0.8, 1); label.renderOrder = 2;
      g.add(label);
      g.position.set(X(e.x) + dir.x * 1.15, -0.1, X(e.y) + dir.z * 1.15); g.userData.phase = i;
      this.balloons.push(g); this.world.add(g);
      // Due funi collegano la mongolfiera alle pietre che danno accesso allo scalo.
      const pts = [e.a, e.b].flatMap((v) => [new THREE.Vector3(X(b.vertices[v].x), 0.03, X(b.vertices[v].y)), new THREE.Vector3(g.position.x, 0.12, g.position.z)]);
      this.world.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#fff6e4' })));
    });
    this.world.add(this.storm, this.spots);
    this.storm.position.set(0, 30, 0);
    this.fit();
  }

  update(v: View) {
    const b = this.board;
    if (!b) return;
    const want = new Set<string>();
    const put = (key: string, make: () => THREE.Object3D) => {
      want.add(key);
      if (this.pieces.has(key)) return;
      const o = make();
      this.pieces.set(key, o); this.world.add(o);
      if (this.calm) return;
      o.scale.setScalar(0.01); this.grow.push({ o, t: 0 });
    };
    v.owner.forEach((p, i) => {
      if (p < 0) return;
      const color = COLORS[v.players[p].color].hex, big = v.level[i] === 2;
      put(`v${i}:${v.level[i]}`, () => {
        const g = new THREE.Group();
        g.add(this.mesh(this.g((big ? 'o' : 'f') + color, () => (big ? osservatorioGeometry(color) : faroGeometry(color)))));
        if (!big) g.add(this.mesh(this.g('lamp', lampGeometry), this.lampMat));
        g.position.set(X(b.vertices[i].x), 0.02, X(b.vertices[i].y));
        return g;
      });
    });
    v.bridges.forEach((p, i) => {
      if (p < 0) return;
      const color = COLORS[v.players[p].color].hex, e = b.edges[i];
      put('e' + i, () => {
        const o = this.mesh(this.g('p' + color, () => ponteGeometry(color)));
        o.position.set(X(e.x), 0, X(e.y));
        o.rotation.y = -Math.atan2(b.vertices[e.b].y - b.vertices[e.a].y, b.vertices[e.b].x - b.vertices[e.a].x);
        return o;
      });
    });
    for (const [k, o] of this.pieces) if (!want.has(k)) { this.world.remove(o); this.pieces.delete(k); }
    const h = b.hexes[v.storm];
    this.stormTo.set(X(h.x), 1.75, X(h.y));
    if (this.storm.position.y > 20) this.storm.position.copy(this.stormTo);
    for (const s of this.tokens) s.material.opacity = s.userData.hex === v.storm ? 0.45 : 1;
    this.renderer.shadowMap.needsUpdate = true;
  }

  /** Fa pulsare le isole che hanno appena prodotto. */
  pulse(sum: number, storm: number) {
    this.board?.hexes.forEach((h, i) => { if (h.num === sum && i !== storm) this.glow.set(i, 1.6); });
  }

  setPicks(p: Pick) {
    this.spots.clear(); this.hits = []; this.hover = null; this.canvas.style.cursor = '';
    if (!p || !this.board) return;
    for (const id of p.ids) {
      const at = p.kind === 'v' ? this.board.vertices[id] : p.kind === 'e' ? this.board.edges[id] : this.board.hexes[id];
      const ring = p.kind === 'v' ? this.g('rv', () => new THREE.RingGeometry(0.24, 0.38, 28).rotateX(-Math.PI / 2))
        : p.kind === 'h' ? this.g('rh', () => new THREE.RingGeometry(S * 0.72, S * 0.82, 6, 1, Math.PI / 6).rotateX(-Math.PI / 2))
          : this.g('re', () => new THREE.PlaneGeometry(S * 0.55, 0.24).rotateX(-Math.PI / 2));
      const shape = p.kind === 'v' ? this.g('hv', () => new THREE.SphereGeometry(0.62, 8, 6))
        : p.kind === 'h' ? this.g('hh', () => new THREE.CylinderGeometry(S * 0.86, S * 0.86, 0.5, 6))
          : this.g('he', () => new THREE.SphereGeometry(0.55, 8, 6).scale(1.3, 1, 0.9));
      const o = new THREE.Mesh(ring, this.spotMat), hit = new THREE.Mesh(shape, this.hitMat);
      o.position.set(X(at.x), 0.1, X(at.y)); o.renderOrder = 5;
      if (p.kind === 'e') {
        const e = this.board.edges[id], a = this.board.vertices[e.a], b = this.board.vertices[e.b];
        o.rotation.y = hit.rotation.y = -Math.atan2(b.y - a.y, b.x - a.x);
      }
      hit.position.copy(o.position); hit.userData = { kind: p.kind, id, ring: o };
      this.spots.add(o, hit); this.hits.push(hit);
    }
  }

  render() {
    this.clock.update();
    const dt = Math.min(0.1, this.clock.getDelta()), t = this.clock.getElapsed();
    this.controls.update();
    if (!this.calm) {
      this.clouds.uniforms.t.value = t;
      for (const b of this.balloons) b.position.y = -0.1 + Math.sin(t * 0.9 + b.userData.phase * 1.7) * 0.09;
      this.storm.rotation.y = t * 0.35;
      this.bolt.intensity = Math.sin(t * 1.3) > 0.93 && Math.sin(t * 47) > 0 ? 60 : 0;
    }
    this.storm.position.lerp(this.stormTo, this.calm ? 1 : 1 - Math.exp(-dt * 3.2));
    if (this.grow.length) {
      this.grow = this.grow.filter((g) => { g.t = Math.min(1, g.t + dt * 2.4); g.o.scale.setScalar(Math.max(0.01, ease(g.t))); return g.t < 1; });
      this.renderer.shadowMap.needsUpdate = true;
    }
    for (const s of this.tokens) {
      const k = this.glow.get(s.userData.hex) ?? 0;
      s.scale.setScalar(1.02 * (1 + Math.sin(Math.min(1, k) * Math.PI) * 0.45));
      if (k > 0) this.glow.set(s.userData.hex, k - dt);
    }
    if (this.hits.length) {
      const k = this.calm ? 1 : 1 + Math.sin(t * 4) * 0.08;
      for (const h of this.hits) (h.userData.ring as THREE.Object3D).scale.setScalar(h === this.hover ? 1.35 : k);
    }
    this.renderer.render(this.scene, this.camera);
  }
}

/** Le isole galleggiano a quote appena diverse. */
const TOP_OFFSET = (i: number) => -0.05 + ((i * 37) % 7) * 0.018;

const cache = new Map<string, THREE.Texture>();
function texture(key: string, w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  if (!cache.has(key)) {
    const el = document.createElement('canvas');
    el.width = w; el.height = h;
    draw(el.getContext('2d')!);
    const t = new THREE.CanvasTexture(el);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    cache.set(key, t);
  }
  return cache.get(key)!;
}
function numberTexture(n: number) {
  return texture('n' + n, 192, 192, (c) => {
    const hot = n === 6 || n === 8, p = 6 - Math.abs(7 - n);
    c.fillStyle = 'rgba(40,24,40,.28)'; c.beginPath(); c.arc(96, 102, 78, 0, 7); c.fill();
    c.fillStyle = hot ? '#d8402b' : '#fff8e8'; c.beginPath(); c.arc(96, 94, 78, 0, 7); c.fill();
    c.lineWidth = 6; c.strokeStyle = hot ? '#ffd9a8' : '#c9a66b'; c.beginPath(); c.arc(96, 94, 69, 0, 7); c.stroke();
    c.fillStyle = hot ? '#fff' : '#2c2742';
    c.font = '700 88px "Fredoka Variable", system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(String(n), 96, 86);
    for (let i = 0; i < p; i++) { c.beginPath(); c.arc(96 + (i - (p - 1) / 2) * 15, 139, 5, 0, 7); c.fill(); }
  });
}
function dockTexture(res: keyof typeof RES_COLOR | null) {
  return texture('d' + res, 256, 128, (c) => {
    c.fillStyle = '#2c2742'; c.beginPath(); c.roundRect(6, 14, 244, 100, 50); c.fill();
    c.fillStyle = '#fff'; c.font = '700 82px "Fredoka Variable", system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(res ? '2:1' : '3:1', res ? 164 : 128, 68);
    if (res) { c.save(); c.translate(22, 28); c.scale(3, 3); c.fillStyle = RES_COLOR[res]; c.fill(new Path2D(resPath[res])); c.restore(); }
  });
}
