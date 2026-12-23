import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { isRes, type Board, type Res, type View, type World } from '../game/types';
import { COLORS } from '../ui/text';
import { getWorld, look } from '../ui/skin';
import { aeronaveGeometry, balloonGeometry, borgoGeometry, castelloGeometry, moloGeometry, naveGeometry, piazzaGeometry, stradaGeometry, faroGeometry, islandGeometry, lampGeometry, osservatorioGeometry, ponteGeometry, S, stoneGeometry, stormGeometry } from './build';

export type Pick = { kind: 'v' | 'e' | 'h'; ids: number[] } | null;
export type Quality = 'alta' | 'bassa';
export type Place = { kind: 'v' | 'e' | 'h' | 'd'; id: number };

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
  private shoalMat = new THREE.MeshBasicMaterial({ color: '#58b9bf' });
  private spotMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, depthTest: false });
  private hitMat = new THREE.MeshBasicMaterial({ visible: false });
  private clouds!: THREE.ShaderMaterial;
  private sea!: THREE.ShaderMaterial;
  private seaMesh!: THREE.Mesh;
  private skyMesh!: THREE.Mesh;
  private world3: World = 'nembora';
  /** Nelle mappe grandi i segnali crescono, per restare leggibili da lontano. */
  private big = 1;
  private swim: THREE.Object3D[] = [];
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
  private fx: { o: THREE.Object3D; t: number; len: number; run: (k: number) => void }[] = [];
  private flash = 12;
  private odd = false;
  private owner: number[] = [];
  /** Segnala cosa c'è sotto il puntatore, per le spiegazioni sulla mappa. */
  onHover: (p: Place | null, x: number, y: number, touch: boolean) => void = () => {};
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
      else if (e.pointerType !== 'mouse') this.onHover(this.placeAt(e), e.clientX, e.clientY, true);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.hover = this.hit(e);
      canvas.style.cursor = this.hover ? 'pointer' : '';
      this.onHover(e.buttons ? null : this.placeAt(e), e.clientX, e.clientY, false);
    });
    canvas.addEventListener('pointerleave', () => this.onHover(null, 0, 0, false));
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement!);
    this.resize();
    const loop = () => { this.frame = requestAnimationFrame(loop); this.render(); };
    loop();
  }

  dispose() { cancelAnimationFrame(this.frame); this.controls.dispose(); this.renderer.dispose(); }

  private ray(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera);
    return ray;
  }
  /** Lo scalo, l'edificio o l'isola nel punto indicato. */
  private placeAt(e: PointerEvent): Place | null {
    const b = this.board, ray = this.ray(e).ray;
    if (!b) return null;
    const d = this.balloons.findIndex((o) => ray.distanceToPoint(o.position.clone().setY(0.6)) < 0.75);
    if (d >= 0) return { kind: 'd', id: d };
    const v = b.vertices.findIndex((p, i) => this.owner[i] >= 0 && ray.distanceToPoint(new THREE.Vector3(X(p.x), 0.4, X(p.y))) < 0.42);
    if (v >= 0) return { kind: 'v', id: v };
    const p = ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.1), new THREE.Vector3());
    const h = p ? b.hexes.findIndex((q) => q.terrain !== 'mare' && Math.hypot(X(q.x) - p.x, X(q.y) - p.z) < S * 0.82) : -1;
    return h >= 0 ? { kind: 'h', id: h } : null;
  }

  private hit(e: PointerEvent): THREE.Mesh | null {
    if (!this.hits.length) return null;
    const ray = this.ray(e);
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
    const wide = w >= 1280;
    const free = wide ? { l: 252, r: 292, t: 78, b: 218 } : { l: w > 700 ? 230 : 6, r: 52, t: 128, b: 250 };
    const fw = Math.max(120, w - free.l - free.r), fh = Math.max(120, h - free.t - free.b);
    const seen = this.board.vertices.filter((v) => v.hexes.some((h) => this.board!.hexes[h].terrain !== 'mare'));
    const pts = [...seen.map((v) => new THREE.Vector3(X(v.x), 0, X(v.y))),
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
    this.skyMesh = sea;
    this.sea = new THREE.ShaderMaterial({
      uniforms: { t: { value: 0 } }, fog: false,
      vertexShader: this.clouds.vertexShader,
      fragmentShader: `uniform float t;varying vec3 w;${noise}
        void main(){
          vec2 p=w.xz;float a=fbm(p*.16+t*.03),b=n(p*.9+vec2(t*.25,a*5.));
          vec3 col=mix(vec3(.035,.26,.42),vec3(.08,.46,.58),a);
          col=mix(col,vec3(.42,.74,.78),smoothstep(.62,1.,b)*.16);
          float crest=smoothstep(.8,.95,n(p*vec2(1.1,3.4)+vec2(t*.35,-t*.1)))*smoothstep(.45,.75,n(p*.3-t*.05));
          col+=crest*vec3(.34,.31,.26);
          float d=smoothstep(34.,140.,length(p));
          col=mix(col,vec3(.98,.72,.52),d);
          gl_FragColor=vec4(col,1.);
          #include <colorspace_fragment>
        }`,
    });
    this.seaMesh = new THREE.Mesh(new THREE.CircleGeometry(190, 48).rotateX(-Math.PI / 2), this.sea);
    this.seaMesh.position.y = -0.4; this.seaMesh.renderOrder = -2;
    this.scene.add(this.seaMesh);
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

  /** `refit` è falso quando si dirada la nebbia: la mappa si ridisegna senza muovere la visuale. */
  setBoard(b: Board, refit = true) {
    this.board = b;
    const classic = (this.world3 = getWorld()) === 'classica';
    this.seaMesh.visible = classic; this.skyMesh.visible = !classic;
    this.world.clear(); this.pieces.clear(); this.tokens = []; this.balloons = []; this.swim = []; this.grow = []; this.fx = [];
    const land = b.hexes.filter((h) => h.terrain !== 'mare').length;
    this.big = land > 60 ? 1.3 : land > 40 ? 1.18 : 1;
    const outline: THREE.Vector3[] = [];
    b.hexes.forEach((h, i) => {
      const x = X(h.x), z = X(h.y);
      if (h.terrain === 'mare') {
        for (let k = 0; k < 6; k++) for (const v of [h.v[k], h.v[(k + 1) % 6]]) outline.push(new THREE.Vector3(X(b.vertices[v].x), -0.05, X(b.vertices[v].y)));
        return;
      }
      const o = this.mesh(this.g(`i${this.world3}${h.terrain}${h.q},${h.r}`, () => islandGeometry(h, i, this.world3)));
      o.position.set(x, classic ? 0 : TOP_OFFSET(i), z);
      this.world.add(o);
      if (h.terrain === 'ignota') {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: fogTexture(), transparent: true, depthTest: false }));
        s.position.set(x, 0.75, z); s.scale.setScalar(1); s.renderOrder = 1;
        o.receiveShadow = false; this.world.add(s);
        return;
      }
      if (classic) {
        const shoal = new THREE.Mesh(this.g('shoal', () => new THREE.CylinderGeometry(S * 1.34, S * 1.34, 0.01, 24)), this.shoalMat);
        shoal.position.set(x, -0.385, z); this.world.add(shoal);
      }
      if (isRes(h.terrain)) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: numberTexture(h.num, h.terrain, !!b.far?.includes(i)), transparent: true, depthTest: false }));
        s.position.set(x, 0.5, z); s.scale.set(TOKEN_W * this.big, TOKEN_H * this.big, 1); s.renderOrder = 1; s.userData.hex = i;
        this.tokens.push(s); this.world.add(s);
      }
    });
    // Reticolo leggero sulle rotte possibili dell'espansione.
    if (outline.length) this.world.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(outline), new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.22 })));
    const ground = b.vertices.filter((v) => v.hexes.some((h) => b.hexes[h].terrain !== 'mare' && b.hexes[h].terrain !== 'ignota'));
    const stones = new THREE.InstancedMesh(this.g(classic ? 'piazza' : 'stone', classic ? piazzaGeometry : stoneGeometry), this.mat, ground.length), m = new THREE.Matrix4();
    ground.forEach((v, i) => stones.setMatrixAt(i, m.makeRotationY(i).setPosition(X(v.x), classic ? 0.02 : -0.03, X(v.y))));
    stones.receiveShadow = stones.castShadow = true;
    this.world.add(stones);

    b.docks.forEach((d, i) => {
      const e = b.edges[d.edge], h = b.hexes[e.hexes.find((k) => b.hexes[k].terrain !== 'mare' && b.hexes[k].terrain !== 'ignota')!], dir = new THREE.Vector3(e.x - h.x, 0, e.y - h.y).normalize();
      const g = new THREE.Group(), color = d.res ? look(d.res).color : '#e4573d';
      const craft = this.mesh(this.g((classic ? 'm' : 'b') + color, () => (classic ? moloGeometry(color) : balloonGeometry(color))));
      craft.rotation.y = classic ? -Math.atan2(dir.z, dir.x) + Math.PI / 2 : 0;
      g.add(craft);
      const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: dockTexture(d.res), transparent: true, depthTest: !classic }));
      label.position.set(0, classic ? 0.05 : 0.1, classic ? 0.8 : 0.5); label.scale.set(1.6, 0.8, 1); label.renderOrder = 2;
      g.add(label);
      g.position.set(X(e.x) + dir.x * 1.15, classic ? SEA_Y : -0.1, X(e.y) + dir.z * 1.15); g.userData.phase = i; g.userData.y = g.position.y;
      this.balloons.push(g); this.world.add(g);
      // Due funi (o passerelle) collegano lo scalo ai punti che ne danno accesso.
      const pts = [e.a, e.b].flatMap((v) => [new THREE.Vector3(X(b.vertices[v].x), 0.03, X(b.vertices[v].y)), new THREE.Vector3(g.position.x, 0.12, g.position.z)]);
      this.world.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#fff6e4' })));
    });
    this.world.add(this.storm, this.spots);
    if (refit) { this.storm.position.set(0, 30, 0); this.fit(); }
  }

  /** `quiet` posa i pezzi già presenti senza animarli. */
  update(v: View, quiet = false) {
    const b = this.board;
    if (!b) return;
    this.owner = v.owner;
    const want = new Set<string>();
    const put = (key: string, make: () => THREE.Object3D) => {
      want.add(key);
      if (this.pieces.has(key)) return;
      const o = make();
      this.pieces.set(key, o); this.world.add(o);
      if (this.calm || quiet) return;
      o.scale.setScalar(0.01); this.grow.push({ o, t: 0 });
    };
    v.owner.forEach((p, i) => {
      if (p < 0) return;
      const color = COLORS[v.players[p].color].hex, big = v.level[i] === 2;
      put(`v${i}:${v.level[i]}`, () => {
        const g = new THREE.Group();
        const classic = this.world3 === 'classica';
        g.add(this.mesh(classic ? this.g((big ? 'K' : 'B') + color, () => (big ? castelloGeometry(color) : borgoGeometry(color)))
          : this.g((big ? 'o' : 'f') + color, () => (big ? osservatorioGeometry(color) : faroGeometry(color)))));
        if (!big && !classic) g.add(this.mesh(this.g('lamp', lampGeometry), this.lampMat));
        g.position.set(X(b.vertices[i].x), 0.02, X(b.vertices[i].y));
        return g;
      });
    });
    v.bridges.forEach((p, i) => {
      if (p < 0) return;
      const color = COLORS[v.players[p].color].hex, e = b.edges[i];
      put('e' + i, () => {
        const classic = this.world3 === 'classica', boat = v.boats[i];
        const o = this.mesh(boat ? this.g((classic ? 'n' : 'a') + color, () => (classic ? naveGeometry(color) : aeronaveGeometry(color)))
          : this.g((classic ? 's' : 'p') + color, () => (classic ? stradaGeometry(color) : ponteGeometry(color))));
        o.position.set(X(e.x), boat && classic ? SEA_Y : 0, X(e.y));
        if (boat) { o.userData = { phase: i, y: o.position.y }; this.swim.push(o); }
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

  private spot(p: { kind: string; id: number }) {
    const b = this.board!, q = p.kind === 'v' ? b.vertices[p.id] : p.kind === 'e' ? b.edges[p.id] : b.hexes[p.id];
    return new THREE.Vector3(X(q.x), 0, X(q.y));
  }
  private effect(o: THREE.Object3D, len: number, run: (k: number) => void, delay = 0) {
    o.visible = false; this.world.add(o);
    this.fx.push({ o, t: -delay, len, run });
  }
  /** Colonna di luce e nome del giocatore: mostra dove è appena successo qualcosa. */
  ping(p: { kind: string; id: number }, color: string, name: string) {
    if (!this.board) return;
    const at = this.spot(p), mat = new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const g = new THREE.Group(), ring = new THREE.Mesh(this.g('ping', () => new THREE.RingGeometry(0.8, 1, 40).rotateX(-Math.PI / 2)), mat);
    const beam = new THREE.Mesh(this.g('beam', () => new THREE.CylinderGeometry(0.1, 0.24, 3.4, 12, 1, true).translate(0, 1.7, 0)), mat);
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: nameTexture(name, color), transparent: true, depthTest: false }));
    tag.scale.set(2.6, 0.65, 1); tag.position.y = 2.1; tag.renderOrder = 8;
    g.add(ring, beam, tag); g.position.copy(at).setY(0.12);
    this.effect(g, 2.6, (k) => {
      const fade = Math.min(1, (1 - k) * 3);
      ring.scale.setScalar(this.calm ? 1 : 0.4 + ((k * 2.6) % 1) * 1.2);
      mat.opacity = 0.6 * fade; tag.material.opacity = fade;
    });
  }
  /** Le risorse prodotte salgono dagli edifici che le ricevono. */
  harvest(sum: number, v: View) {
    this.board?.hexes.forEach((h, i) => {
      if (h.num !== sum || i === v.storm || !isRes(h.terrain)) return;
      for (const id of h.v) {
        const o = v.owner[id];
        if (o < 0) continue;
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: gainTexture(h.terrain, v.level[id] + (this.board!.far?.includes(i) ? 1 : 0), COLORS[v.players[o].color].hex), transparent: true, depthTest: false }));
        const from = this.spot({ kind: 'h', id: i }).setY(0.8), to = this.spot({ kind: 'v', id }).setY(1.5);
        s.scale.set(1.5, 0.75, 1); s.renderOrder = 7;
        this.effect(s, 2.4, (k) => {
          s.position.lerpVectors(from, to, this.calm ? 1 : 1 - (1 - Math.min(1, k * 2.2)) ** 3);
          s.material.opacity = Math.min(1, (1 - k) * 4);
        }, 0.35);
      }
    });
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
      this.clouds.uniforms.t.value = this.sea.uniforms.t.value = t;
      for (const o of this.swim) o.position.y = o.userData.y + Math.sin(t * 1.4 + o.userData.phase) * 0.04;
      for (const b of this.balloons) b.position.y = b.userData.y + Math.sin(t * 0.9 + b.userData.phase * 1.7) * (this.world3 === 'classica' ? 0.04 : 0.09);
      this.storm.rotation.y = t * 0.35;
      // Un solo lampo morbido ogni 18-35 secondi.
      this.flash -= dt;
      this.bolt.intensity = this.flash < 0 ? 34 * Math.sin(Math.min(1, -this.flash / 0.5) * Math.PI) : 0;
      if (this.flash < -0.5) this.flash = 18 + Math.random() * 17;
      // La tempesta gira e le mongolfiere ondeggiano: l'ombra va ridisegnata insieme a loro.
      this.odd = !this.odd;
      if (this.odd) this.renderer.shadowMap.needsUpdate = true;
    }
    this.storm.position.lerp(this.stormTo, this.calm ? 1 : 1 - Math.exp(-dt * 3.2));
    if (this.grow.length) {
      this.grow = this.grow.filter((g) => { g.t = Math.min(1, g.t + dt * 2.4); g.o.scale.setScalar(Math.max(0.01, ease(g.t))); return g.t < 1; });
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.fx = this.fx.filter((f) => {
      f.t += dt;
      if (f.t >= f.len) { this.world.remove(f.o); return false; }
      f.o.visible = f.t >= 0;
      if (f.t >= 0) f.run(f.t / f.len);
      return true;
    });
    for (const s of this.tokens) {
      const k = this.glow.get(s.userData.hex) ?? 0;
      const z = this.big * (1 + Math.sin(Math.min(1, k) * Math.PI) * 0.4);
      s.scale.set(TOKEN_W * z, TOKEN_H * z, 1);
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
/** Livello a cui galleggiano le navi. */
const SEA_Y = -0.42;
const TOKEN_W = 1.72, TOKEN_H = 1.075;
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
function icon(c: CanvasRenderingContext2D, r: Res, x: number, y: number, size: number, fill = '#fff') {
  c.save(); c.translate(x - size / 2, y - size / 2); c.scale(size / 24, size / 24);
  c.fillStyle = fill; c.fill(new Path2D(look(r).path)); c.restore();
}
function pill(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string) {
  c.fillStyle = fill; c.beginPath(); c.roundRect(x, y, w, h, h / 2); c.fill();
}
const FONT = '"Fredoka Variable", system-ui, sans-serif';

/** Segnale di un'isola: a sinistra la risorsa, a destra il numero che la fa produrre. */
function numberTexture(n: number, res: Res, rich: boolean) {
  return texture(`n${n}${getWorld()}${res}${rich}`, 256, 160, (c) => {
    const hot = n === 6 || n === 8, p = 6 - Math.abs(7 - n);
    pill(c, 6, 22, 244, 132, 'rgba(40,24,40,.3)');
    pill(c, 6, 12, 244, 132, '#fff8e8');
    c.fillStyle = look(res).color; c.beginPath(); c.arc(72, 78, 58, 0, 7); c.fill();
    icon(c, res, 72, 78, 78);
    c.fillStyle = hot ? '#d8402b' : '#2c2742';
    c.font = `700 88px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(String(n), 184, 72);
    for (let i = 0; i < p; i++) { c.beginPath(); c.arc(184 + (i - (p - 1) / 2) * 15, 122, 5.5, 0, 7); c.fill(); }
    if (rich) {
      c.fillStyle = '#2ca584'; c.beginPath(); c.arc(224, 32, 30, 0, 7); c.fill();
      c.fillStyle = '#fff'; c.font = `700 36px ${FONT}`; c.fillText('+1', 223, 34);
    }
  });
}
function fogTexture() {
  return texture('nebbia', 128, 128, (c) => {
    c.fillStyle = '#5b5480'; c.beginPath(); c.arc(64, 64, 54, 0, 7); c.fill();
    c.fillStyle = '#fff'; c.font = `700 84px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('?', 64, 68);
  });
}
function dockTexture(res: Res | null) {
  return texture('d' + getWorld() + res, 256, 128, (c) => {
    pill(c, 6, 14, 244, 100, '#2c2742');
    if (res) { c.fillStyle = look(res).color; c.beginPath(); c.arc(58, 64, 44, 0, 7); c.fill(); icon(c, res, 58, 64, 58); }
    c.fillStyle = '#fff'; c.font = `600 74px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(res ? '2:1' : '3:1', res ? 168 : 128, 68);
  });
}
function gainTexture(res: Res, n: number, color: string) {
  return texture(`g${getWorld()}${res}${n}${color}`, 256, 128, (c) => {
    pill(c, 6, 8, 244, 112, color); pill(c, 16, 18, 224, 92, '#fff8e8');
    c.fillStyle = '#2c2742'; c.font = `700 72px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('+' + n, 88, 68);
    icon(c, res, 180, 64, 70, look(res).color);
  });
}
function nameTexture(name: string, color: string) {
  return texture(`t${name}${color}`, 512, 128, (c) => {
    c.font = `600 66px ${FONT}`;
    const w = Math.min(500, c.measureText(name).width + 70);
    pill(c, 256 - w / 2, 10, w, 108, color); pill(c, 256 - w / 2 + 8, 18, w - 16, 92, '#fff8e8');
    c.fillStyle = '#2c2742'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(name, 256, 68, 440);
  });
}
