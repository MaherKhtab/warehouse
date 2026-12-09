// محرك «المستودع الحي» — three.js خام بلا React داخل الإطارات.
// الأداء: مواد Lambert مشتركة، InstancedMesh للأعمدة والعوارض والصناديق والطرود والجزيئات، ظلال مزيفة بدل خرائط الظل،
// حلقة رسم تعمل فقط والمشهد ظاهر والتبويب نشط وغير موقوف، ودقة بكسل تنخفض تلقائياً إن طال الإطار.
// كل الكتابة إلى DOM (اللافتات) عبر style.transform مباشرة، ولا setState في أي إطار.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  BELT_IN,
  BELT_OUT,
  FLOOR,
  GATE_IN,
  GATE_OUT,
  BAY,
  routeLength,
  type Route,
  type SceneModel,
  type SceneWorker,
} from "./scene-model";

/* ── اللوحة: نفس رموز globals.css ── */
const C = {
  ink950: 0x0a0f1c,
  ink900: 0x111827,
  ink850: 0x151d2e,
  ink800: 0x1b2436,
  ink700: 0x273249,
  ink600: 0x3a475f,
  ink500: 0x5f6b80,
  ink300: 0xb4bccb,
  ink100: 0xeceef3,
  brand300: 0x5eead4,
  brand400: 0x2dd4bf,
  brand500: 0x0d9488,
  brand600: 0x0f766e,
  rose400: 0xfb7185,
  rose600: 0xe11d48,
  amber: 0xfbbf24,
  slab: 0x222c41,
  wood: 0x8a6a46,
} as const;

export interface EngineOptions {
  canvas: HTMLCanvasElement;
  container: HTMLElement;
  model: SceneModel;
  tags: () => Map<string, HTMLElement>;
  reducedMotion: boolean;
  autoTour: boolean;
  onPick: (id: string | null) => void;
  onReady: () => void;
  onLost: () => void;
}

export interface EngineHandle {
  setPaused(paused: boolean): void;
  resetView(): void;
  zoom(direction: 1 | -1): void;
  select(id: string | null): void;
  setTouchOrbit(on: boolean): void;
  dispose(): void;
}

/* ─────────────── المسارات ─────────────── */

interface Sample {
  x: number;
  z: number;
  hx: number;
  hz: number;
  /** 1 ذهاباً، -1 إياباً، 0 واقف. */
  dir: 1 | -1 | 0;
}

function polyline(pts: [number, number][], closed: boolean) {
  const n = closed ? pts.length : pts.length - 1;
  const cum = [0];
  for (let i = 0; i < n; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[(i + 1) % pts.length];
    cum.push(cum[i] + Math.hypot(bx - ax, bz - az));
  }
  return (s: number, out: Sample) => {
    let i = 0;
    while (i < n - 1 && cum[i + 1] < s) i++;
    const [ax, az] = pts[i];
    const [bx, bz] = pts[(i + 1) % pts.length];
    const seg = cum[i + 1] - cum[i] || 1;
    const u = Math.min(1, Math.max(0, (s - cum[i]) / seg));
    out.x = ax + (bx - ax) * u;
    out.z = az + (bz - az) * u;
    out.hx = (bx - ax) / seg;
    out.hz = (bz - az) / seg;
  };
}

const smooth = (u: number) => u * u * (3 - 2 * u);

function makeSampler(route: Route) {
  const closed = route.kind === "loop";
  const at = polyline(route.pts, closed);
  const L = routeLength(route.pts, closed);
  if (route.kind === "loop") {
    return (t: number, out: Sample) => {
      at((((t * route.speed) / L + route.phase) % 1) * L, out);
      out.dir = 1;
    };
  }
  const travel = L / route.speed;
  const cycle = 2 * (travel + route.dwell);
  return (t: number, out: Sample) => {
    const tt = (((t / cycle + route.phase) % 1) + 1) % 1 * cycle;
    if (tt < route.dwell) {
      at(0, out);
      out.dir = 0;
    } else if (tt < route.dwell + travel) {
      at(L * smooth((tt - route.dwell) / travel), out);
      out.dir = 1;
    } else if (tt < 2 * route.dwell + travel) {
      at(L, out);
      out.dir = 0;
    } else {
      at(L * (1 - smooth((tt - 2 * route.dwell - travel) / travel)), out);
      out.hx = -out.hx;
      out.hz = -out.hz;
      out.dir = -1;
    }
  };
}

/* ─────────────── المحرك ─────────────── */

export function createWarehouseEngine(opts: EngineOptions): EngineHandle {
  const { canvas, container, model, reducedMotion } = opts;
  const coarse = window.matchMedia("(pointer: coarse)").matches;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: window.devicePixelRatio < 2, alpha: true, powerPreference: "high-performance" });
  let dpr = Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 1.75);
  renderer.setPixelRatio(dpr);
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(C.ink950, 60, 120);
  const camera = new THREE.PerspectiveCamera(35, 1, 0.5, 220);

  /* الإضاءة: سماء باردة هادئة + شمس دافئة + حافة نعناعية خافتة — لا وهج يجهد العين */
  scene.add(new THREE.HemisphereLight(0xdff4ff, C.ink950, 1.7));
  const sun = new THREE.DirectionalLight(0xfff3e0, 2.1);
  sun.position.set(12, 22, 10);
  scene.add(sun);
  const rim = new THREE.DirectionalLight(C.brand300, 0.55);
  rim.position.set(-16, 9, -12);
  scene.add(rim);

  /* المواد والمجسمات المشتركة */
  const mats = new Map<string, THREE.Material>();
  const lam = (color: number) => {
    const k = `l${color}`;
    if (!mats.has(k)) mats.set(k, new THREE.MeshLambertMaterial({ color }));
    return mats.get(k) as THREE.MeshLambertMaterial;
  };
  const glow = (color: number, opacity: number) => {
    const k = `g${color}-${opacity}`;
    if (!mats.has(k)) mats.set(k, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending }));
    return mats.get(k) as THREE.MeshBasicMaterial;
  };
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const geoms: THREE.BufferGeometry[] = [unitBox];
  const geo = <G extends THREE.BufferGeometry>(g: G) => (geoms.push(g), g);

  const statics = new THREE.Group();
  scene.add(statics);
  const block = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, parent: THREE.Object3D = statics) => {
    const m = new THREE.Mesh(unitBox, mat);
    m.scale.set(w, h, d);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  const hits: THREE.Object3D[] = [];
  const hitBox = (id: string, w: number, h: number, d: number, parent: THREE.Object3D, x = 0, y = h / 2, z = 0) => {
    const m = new THREE.Mesh(unitBox, hitMat);
    m.scale.set(w, h, d);
    m.position.set(x, y, z);
    m.userData.id = id;
    parent.add(m);
    hits.push(m);
    return m;
  };

  /* ── الأرض والمباني ── */
  block(90, 0.1, 50, 0, -0.16, 0, lam(C.ink850));
  block(FLOOR.x * 2, 0.2, FLOOR.z * 2, 0, -0.1, 0, lam(C.slab));

  const gridPts: number[] = [];
  for (let x = -FLOOR.x + 2; x < FLOOR.x; x += 2) gridPts.push(x, 0.005, -FLOOR.z, x, 0.005, FLOOR.z);
  for (let z = -FLOOR.z + 2; z < FLOOR.z; z += 2) gridPts.push(-FLOOR.x, 0.005, z, FLOOR.x, 0.005, z);
  const gridGeo = geo(new THREE.BufferGeometry());
  gridGeo.setAttribute("position", new THREE.Float32BufferAttribute(gridPts, 3));
  const gridMat = new THREE.LineBasicMaterial({ color: C.ink500, transparent: true, opacity: 0.22 });
  mats.set("grid", gridMat);
  statics.add(new THREE.LineSegments(gridGeo, gridMat));

  // خط الممر الرئيسي المتقطع وخطوط السلامة أمام مناطق التخزين
  const dashGeo = geo(new THREE.PlaneGeometry(0.7, 0.09).rotateX(-Math.PI / 2));
  const dashCount = 16;
  const dashes = new THREE.InstancedMesh(dashGeo, glow(C.brand400, 0.55), dashCount);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < dashCount; i++) dashes.setMatrixAt(i, m4.makeTranslation(-10.5 + i * 1.4, 0.012, 0));
  statics.add(dashes);
  for (const z of [-2.45, 2.45]) block(20.4, 0.01, 0.06, 0, 0.008, z, lam(C.brand600));

  // مناطق الاستلام والشحن: تعبئة خافتة وإطار
  const zone = (x0: number, x1: number, z0: number, z1: number, color: number) => {
    const fill = new THREE.Mesh(geo(new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2)), glow(color, 0.07));
    fill.position.set((x0 + x1) / 2, 0.01, (z0 + z1) / 2);
    statics.add(fill);
    const edge = geo(new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(x0, 0.015, z0),
      new THREE.Vector3(x1, 0.015, z0),
      new THREE.Vector3(x1, 0.015, z1),
      new THREE.Vector3(x0, 0.015, z1),
    ]));
    const k = `edge${color}`;
    if (!mats.has(k)) mats.set(k, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.6 }));
    statics.add(new THREE.LineLoop(edge, mats.get(k)));
  };
  zone(9.0, 13.7, -7.7, -3.7, C.brand400);
  zone(-13.7, -9.0, 3.7, 7.7, C.rose400);

  // بقع ضوء ناعمة على الأرض بدل إضاءات نقطية مكلفة
  const poolCanvas = document.createElement("canvas");
  poolCanvas.width = poolCanvas.height = 128;
  const pc = poolCanvas.getContext("2d");
  if (pc) {
    const g = pc.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.45, "rgba(255,255,255,0.35)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    pc.fillStyle = g;
    pc.fillRect(0, 0, 128, 128);
  }
  const poolTex = new THREE.CanvasTexture(poolCanvas);
  const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, color: 0xd9fff8, transparent: true, opacity: 0.11, depthWrite: false, blending: THREE.AdditiveBlending });
  mats.set("pool", poolMat);
  const poolGeo = geo(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
  for (const [x, z, s] of [[5, 0, 11], [-5, 0, 11], [11.4, -5.6, 7], [-11.4, 5.6, 7]] as const) {
    const p = new THREE.Mesh(poolGeo, poolMat);
    p.position.set(x, 0.02, z);
    p.scale.set(s, 1, s);
    statics.add(p);
  }

  // الجداران البعيدان مرتفعان، والقريبان عتبات منخفضة فيبقى الداخل مكشوفاً («رفعنا السقف»)
  const wallH = 3.4;
  block(FLOOR.x * 2 + 0.3, wallH, 0.3, 0, wallH / 2, -FLOOR.z - 0.15, lam(C.ink700));
  block(0.3, wallH, GATE_OUT.z - 1.7 + FLOOR.z, -FLOOR.x - 0.15, wallH / 2, (-FLOOR.z + GATE_OUT.z - 1.7) / 2, lam(C.ink700));
  block(0.3, 0.45, FLOOR.z - GATE_OUT.z - 1.7, -FLOOR.x - 0.15, 0.225, (GATE_OUT.z + 1.7 + FLOOR.z) / 2, lam(C.ink600));
  block(0.3, 0.45, GATE_IN.z - 1.7 + FLOOR.z, FLOOR.x + 0.15, 0.225, (-FLOOR.z + GATE_IN.z - 1.7) / 2, lam(C.ink600));
  block(0.3, 0.45, FLOOR.z - GATE_IN.z - 1.7, FLOOR.x + 0.15, 0.225, (GATE_IN.z + 1.7 + FLOOR.z) / 2, lam(C.ink600));
  block(FLOOR.x * 2 + 0.6, 0.45, 0.3, 0, 0.225, FLOOR.z + 0.15, lam(C.ink600));
  // نوافذ علوية مضاءة بخفوت على الجدار الخلفي
  const winMat = glow(C.brand300, 0.16);
  for (let x = -FLOOR.x + 1.6; x < FLOOR.x - 1; x += 3.2) block(2.2, 0.7, 0.02, x, 2.55, -FLOOR.z + 0.02, winMat);
  for (let z = -FLOOR.z + 1.6; z < GATE_OUT.z - 2.5; z += 3.2) block(0.02, 0.7, 2.2, -FLOOR.x + 0.02, 2.55, z, winMat);

  // البوابتان: إطار ولافتة مضيئة بلون الاتجاه
  const portal = (x: number, z: number, color: number) => {
    const post = lam(C.ink600);
    block(0.3, 3.7, 0.3, x, 1.85, z - 1.65, post);
    block(0.3, 3.7, 0.3, x, 1.85, z + 1.65, post);
    block(0.32, 0.3, 3.6, x, 3.75, z, post);
    block(0.34, 0.12, 3.0, x, 3.75, z, glow(color, 0.9));
    const sill = new THREE.Mesh(geo(new THREE.PlaneGeometry(2.6, 3.0).rotateX(-Math.PI / 2)), glow(color, 0.16));
    sill.position.set(x - Math.sign(x) * 1.3, 0.02, z);
    statics.add(sill);
  };
  portal(GATE_IN.x + 0.15, GATE_IN.z, C.brand400);
  portal(GATE_OUT.x - 0.15, GATE_OUT.z, C.rose400);
  hitBox("gate:in", 1.6, 4.2, 3.6, statics, GATE_IN.x, 2.1, GATE_IN.z);
  hitBox("gate:out", 1.6, 4.2, 3.6, statics, GATE_OUT.x, 2.1, GATE_OUT.z);

  // السيران
  const belt = (x0: number, x1: number, z: number) => {
    const len = Math.abs(x1 - x0);
    const cx = (x0 + x1) / 2;
    block(len, 0.5, 1.0, cx, 0.25, z, lam(C.ink600));
    block(len, 0.04, 0.84, cx, 0.52, z, lam(C.ink500));
    for (let x = Math.min(x0, x1) + 0.4; x < Math.max(x0, x1); x += 1.6) block(0.1, 0.5, 1.04, x, 0.25, z, lam(C.ink700));
  };
  belt(BELT_IN.x0, BELT_IN.x1, BELT_IN.z);
  belt(BELT_OUT.x0, BELT_OUT.x1, BELT_OUT.z);

  /* ── المركبات: شاحنة المورد (نعناعية) وعربة العملاء (وردية) ── */
  const wheelGeo = geo(new THREE.CylinderGeometry(0.45, 0.45, 0.35, 14).rotateX(Math.PI / 2));
  const wheel = (x: number, z: number, parent: THREE.Object3D) => {
    const w = new THREE.Mesh(wheelGeo, lam(C.ink950));
    w.position.set(x, 0.45, z);
    parent.add(w);
  };
  {
    const t = new THREE.Group();
    t.position.set(24.2, 0, GATE_IN.z);
    block(7, 2.7, 2.5, 0, 1.9, 0, lam(C.ink100), t);
    block(7.02, 0.22, 2.52, 0, 1.1, 0, lam(C.brand400), t);
    block(1.9, 2.2, 2.4, 4.5, 1.55, 0, lam(C.brand500), t);
    block(0.05, 0.8, 1.9, 5.46, 2.05, 0, lam(C.ink900), t);
    for (const x of [-2.6, -1.6, 4.3]) for (const z of [-1.05, 1.05]) wheel(x, z, t);
    statics.add(t);
  }
  {
    const v = new THREE.Group();
    v.position.set(-23.3, 0, GATE_OUT.z);
    block(4.6, 2.2, 2.2, 0, 1.6, 0, lam(C.ink100), v);
    block(4.62, 0.2, 2.22, 0, 1.0, 0, lam(C.rose400), v);
    block(1.5, 1.7, 2.1, -3.0, 1.35, 0, lam(C.rose600), v);
    block(0.05, 0.7, 1.7, -3.76, 1.75, 0, lam(C.ink900), v);
    for (const x of [1.3, -2.9]) for (const z of [-0.95, 0.95]) wheel(x, z, v);
    statics.add(v);
  }

  /* ── مناطق التخزين الأرضية: لا رفوف. كل موقع مساحة مخططة على الأرض تُرصّ فيها منصات مغلّفة فوق بعضها.
        خمس طبقات مُكرَّرة: البلاط، خطوط التخطيط، المنصات الخشبية، الحمولات، وأوتاد الزوايا. ── */
  const racks = model.racks;
  const stackH = BAY.levels * BAY.levelH + 0.2;
  const pads = new THREE.InstancedMesh(unitBox, lam(C.ink700), Math.max(1, racks.length));
  const marks = new THREE.InstancedMesh(unitBox, lam(C.amber), Math.max(1, racks.length * 4));
  const corners = new THREE.InstancedMesh(unitBox, lam(C.brand400), Math.max(1, racks.length * 4));
  const totalCartons = racks.reduce((n, r) => n + r.cartons, 0);
  const pallets = new THREE.InstancedMesh(unitBox, lam(C.wood), Math.max(1, totalCartons));
  const cartons = new THREE.InstancedMesh(unitBox, lam(0xffffff), Math.max(1, totalCartons));
  const q = new THREE.Quaternion();
  const v3 = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const put = (mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, w: number, h: number, d: number) => {
    mesh.setMatrixAt(i, m4.compose(v3.set(x, y, z), q, sc.set(w, h, d)));
  };
  // كرتون رملي وتغليف شفاف مائل للفولاذ: لونان هادئان لا ينافسان النعناعي
  const loadTones = [new THREE.Color(0xd6ac72), new THREE.Color(0xa9b8c9), new THREE.Color(0xe2bf86), new THREE.Color(0xc9a06a)];
  let mi = 0;
  let ki = 0;
  let ci = 0;
  const slotW = BAY.length / BAY.slots;
  const hx = BAY.length / 2 + 0.25;
  const hz = BAY.depth / 2 + 0.25;
  racks.forEach((r, ri) => {
    put(pads, ri, r.x, 0.006, r.z, hx * 2, 0.012, hz * 2);
    put(marks, mi++, r.x, 0.014, r.z - hz, hx * 2, 0.01, 0.07);
    put(marks, mi++, r.x, 0.014, r.z + hz, hx * 2, 0.01, 0.07);
    put(marks, mi++, r.x - hx, 0.014, r.z, 0.07, 0.01, hz * 2);
    put(marks, mi++, r.x + hx, 0.014, r.z, 0.07, 0.01, hz * 2);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) put(corners, ki++, r.x + sx * hx, 0.35, r.z + sz * hz, 0.12, 0.7, 0.12);
    for (let n = 0; n < r.cartons; n++) {
      const lv = Math.floor(n / BAY.slots);
      const s = n % BAY.slots;
      const x = r.x - BAY.length / 2 + slotW * (s + 0.5);
      const y0 = lv * BAY.levelH;
      const h = BAY.levelH - 0.2 - ((n * 7) % 3) * 0.05;
      put(pallets, ci, x, y0 + 0.07, r.z, slotW * 0.86, 0.14, BAY.depth * 0.9);
      put(cartons, ci, x, y0 + 0.14 + h / 2, r.z, slotW * 0.8, h, BAY.depth * 0.82);
      cartons.setColorAt(ci, loadTones[(n * 3 + ri) % loadTones.length]);
      ci++;
    }
    hitBox(r.id, hx * 2 + 0.2, stackH + 0.4, hz * 2 + 0.4, statics, r.x, (stackH + 0.4) / 2, r.z);
  });
  pads.count = racks.length;
  marks.count = mi;
  corners.count = ki;
  pallets.count = ci;
  cartons.count = ci;
  statics.add(pads, marks, corners, pallets, cartons);

  /* ── ظلال مزيفة ناعمة تحت كل ما يتحرك ── */
  const shadowMat = new THREE.MeshBasicMaterial({ map: poolTex, color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false });
  mats.set("shadow", shadowMat);
  const blob = (parent: THREE.Object3D, s: number) => {
    const b = new THREE.Mesh(poolGeo, shadowMat);
    b.position.y = 0.025;
    b.scale.set(s, 1, s);
    parent.add(b);
  };

  /* ── العمال ── */
  const legGeo = geo(new THREE.BoxGeometry(0.15, 0.72, 0.17).translate(0, -0.36, 0));
  const armGeo = geo(new THREE.BoxGeometry(0.11, 0.62, 0.12).translate(0, -0.31, 0));
  const headGeo = geo(new THREE.IcosahedronGeometry(0.16, 1));
  const helmetGeo = geo(new THREE.SphereGeometry(0.19, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2));
  const skins = [0xc68b62, 0x8d5a3b, 0xe0ac7e];
  const vestFor: Record<SceneWorker["role"], number> = {
    receive: C.brand400,
    putaway: C.brand300,
    pick: C.rose400,
    count: C.brand300,
    ship: C.rose400,
    lead: 0xe2e8f0,
  };

  interface Actor {
    id: string;
    root: THREE.Group;
    body: THREE.Group;
    sample: (t: number, out: Sample) => void;
    active: boolean;
    yaw: number;
    stride: number;
    lx: number;
    lz: number;
    worker?: { legL: THREE.Group; legR: THREE.Group; armL: THREE.Group; armR: THREE.Group; carton: THREE.Mesh | null; beam: THREE.Mesh | null; carryDir: 1 | -1 };
    wheels?: THREE.Mesh[];
  }
  const actors: Actor[] = [];
  const S: Sample = { x: 0, z: 0, hx: 0, hz: 1, dir: 0 };

  const limb = (g: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, parent: THREE.Object3D) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, 0);
    pivot.add(new THREE.Mesh(g, mat));
    parent.add(pivot);
    return pivot;
  };

  model.workers.forEach((w, i) => {
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    const pants = lam(C.ink700);
    const legL = limb(legGeo, pants, -0.11, 0.76, body);
    const legR = limb(legGeo, pants, 0.11, 0.76, body);
    block(0.44, 0.6, 0.27, 0, 1.08, 0, lam(vestFor[w.role]), body);
    block(0.45, 0.06, 0.28, 0, 1.0, 0, lam(0xf8fafc), body); // شريط عاكس
    const skin = lam(skins[i % skins.length]);
    const armL = limb(armGeo, lam(vestFor[w.role]), -0.29, 1.34, body);
    const armR = limb(armGeo, lam(vestFor[w.role]), 0.29, 1.34, body);
    const head = new THREE.Mesh(headGeo, skin);
    head.position.y = 1.56;
    body.add(head);
    const helmet = new THREE.Mesh(helmetGeo, lam(w.role === "lead" ? C.brand400 : 0xf1f5f9));
    helmet.position.y = 1.6;
    body.add(helmet);
    let carton: THREE.Mesh | null = null;
    if (w.carries) {
      carton = block(0.42, 0.32, 0.34, 0, 1.05, 0.36, lam(0xd6ac72), body);
    }
    let beam: THREE.Mesh | null = null;
    if (w.scanner) {
      block(0.08, 0.05, 0.16, 0, -0.62, 0.02, lam(C.ink900), armR);
      beam = block(0.02, 0.02, 1.4, 0, -0.64, 0.8, glow(C.brand300, 0.75), armR);
    }
    blob(root, 0.9);
    hitBox(w.id, 0.8, 1.9, 0.8, root);
    scene.add(root);
    actors.push({
      id: w.id,
      root,
      body,
      sample: makeSampler(w.route),
      active: w.active,
      yaw: 0,
      stride: 0,
      lx: NaN,
      lz: NaN,
      worker: { legL, legR, armL, armR, carton, beam, carryDir: w.role === "ship" ? -1 : 1 },
    });
  });

  /* ── الرافعات الشوكية ── */
  const fwGeo = geo(new THREE.CylinderGeometry(0.22, 0.22, 0.16, 12).rotateZ(Math.PI / 2));
  const beaconMat = new THREE.MeshBasicMaterial({ color: C.amber, transparent: true, opacity: 1 });
  mats.set("beacon", beaconMat);
  const beaconGeo = geo(new THREE.IcosahedronGeometry(0.09, 1));
  model.forklifts.forEach((f) => {
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    block(0.95, 0.5, 1.5, 0, 0.45, -0.1, lam(C.brand500), body);
    block(0.95, 0.42, 0.36, 0, 0.62, -0.78, lam(C.ink700), body); // ثقل موازن
    for (const [x, z] of [[-0.42, -0.62], [0.42, -0.62], [-0.42, 0.3], [0.42, 0.3]] as const) block(0.05, 1.25, 0.05, x, 1.32, z, lam(C.ink800), body);
    block(0.95, 0.05, 1.05, 0, 1.95, -0.16, lam(C.ink800), body);
    block(0.4, 0.1, 0.4, 0, 0.78, -0.25, lam(C.ink900), body); // المقعد
    block(0.36, 0.45, 0.22, 0, 1.05, -0.32, lam(C.brand300), body); // السائق
    const dh = new THREE.Mesh(headGeo, lam(skins[1]));
    dh.position.set(0, 1.42, -0.3);
    body.add(dh);
    for (const x of [-0.36, 0.36]) block(0.07, 2.1, 0.08, x, 1.05, 0.72, lam(C.ink500), body); // الصاري
    for (const x of [-0.22, 0.22]) block(0.1, 0.04, 1.0, x, 0.2, 1.22, lam(C.ink300), body); // الشوكتان
    block(0.9, 0.12, 0.9, 0, 0.28, 1.22, lam(C.wood), body); // المنصة
    block(0.7, 0.5, 0.7, 0, 0.59, 1.22, lam(0xd6ac72), body);
    const beacon = new THREE.Mesh(beaconGeo, beaconMat);
    beacon.position.set(0, 2.05, -0.5);
    body.add(beacon);
    const wheels: THREE.Mesh[] = [];
    for (const [x, z] of [[-0.5, -0.55], [0.5, -0.55], [-0.5, 0.45], [0.5, 0.45]] as const) {
      const w = new THREE.Mesh(fwGeo, lam(C.ink950));
      w.position.set(x, 0.22, z);
      body.add(w);
      wheels.push(w);
    }
    blob(root, 2.4);
    hitBox(f.id, 1.6, 2.2, 2.6, root);
    scene.add(root);
    actors.push({ id: f.id, root, body, sample: makeSampler(f.route), active: f.active, yaw: 0, stride: 0, lx: NaN, lz: NaN, wheels });
  });

  /* ── الطرود على السيرين ── */
  const parcelIn = model.belts.in.parcels;
  const parcelOut = model.belts.out.parcels;
  const parcels = new THREE.InstancedMesh(unitBox, lam(0xd6ac72), Math.max(1, parcelIn + parcelOut));
  parcels.count = parcelIn + parcelOut;
  parcels.frustumCulled = false;
  scene.add(parcels);
  const beltLen = BELT_IN.x0 - BELT_IN.x1;

  /* ── التدفق الخيالي: أقواس ضوء من البوابات إلى مناطق التخزين، تحمل جزيئات بسرعة الحركة الحقيقية ── */
  const rackById = new Map(racks.map((r) => [r.id, r]));
  const curves = model.flows.map((f) => {
    const r = rackById.get(f.rackId);
    const top = new THREE.Vector3(r?.x ?? 0, stackH + 0.4, r?.z ?? 0);
    const gate = f.dir === "in" ? new THREE.Vector3(GATE_IN.x, 3.9, GATE_IN.z) : new THREE.Vector3(GATE_OUT.x, 3.9, GATE_OUT.z);
    const [a, b] = f.dir === "in" ? [gate, top] : [top, gate];
    const mid = a.clone().lerp(b, 0.5);
    mid.y = Math.max(a.y, b.y) + 3.2 + a.distanceTo(b) * 0.12;
    return { dir: f.dir, curve: new THREE.QuadraticBezierCurve3(a, mid, b) };
  });
  const arcLines = (dir: "in" | "out", color: number) => {
    const pts: number[] = [];
    for (const c of curves) {
      if (c.dir !== dir) continue;
      const s = c.curve.getPoints(28);
      for (let i = 0; i < s.length - 1; i++) pts.push(s[i].x, s[i].y, s[i].z, s[i + 1].x, s[i + 1].y, s[i + 1].z);
    }
    if (!pts.length) return;
    const g = geo(new THREE.BufferGeometry());
    g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.28, depthWrite: false });
    mats.set(`arc-${dir}`, mat);
    scene.add(new THREE.LineSegments(g, mat));
  };
  arcLines("in", C.brand300);
  arcLines("out", C.rose400);
  const PER_ARC = 3;
  const sparkGeo = geo(new THREE.IcosahedronGeometry(0.14, 1));
  const sparks = new THREE.InstancedMesh(sparkGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending }), Math.max(1, curves.length * PER_ARC));
  mats.set("spark", sparks.material as THREE.Material);
  sparks.count = curves.length * PER_ARC;
  sparks.frustumCulled = false;
  const inColor = new THREE.Color(C.brand300);
  const outColor = new THREE.Color(C.rose400);
  for (let i = 0; i < sparks.count; i++) sparks.setColorAt(i, curves[Math.floor(i / PER_ARC)].dir === "in" ? inColor : outColor);
  scene.add(sparks);

  /* ── حلقة التحديد ── */
  const ring = new THREE.Mesh(geo(new THREE.RingGeometry(0.62, 0.74, 48).rotateX(-Math.PI / 2)), glow(C.brand300, 0.85));
  ring.visible = false;
  scene.add(ring);
  let selected: string | null = null;
  const ringScale = (id: string) => (id.startsWith("rack") ? 3.8 : id.startsWith("gate") ? 2.6 : id.startsWith("forklift") ? 2.0 : 1.0);

  /* ثبّت المصفوفات الثابتة: لا إعادة حساب لكل إطار */
  statics.updateMatrixWorld(true);
  statics.traverse((o) => {
    o.matrixAutoUpdate = false;
  });

  /* ─────────────── التحريك ─────────────── */
  const tmpV = new THREE.Vector3();
  const animate = (t: number, dt: number) => {
    for (const a of actors) {
      if (a.active) a.sample(t, S);
      else a.sample(0, S);
      const moved = Number.isNaN(a.lx) ? 0 : Math.hypot(S.x - a.lx, S.z - a.lz);
      a.lx = S.x;
      a.lz = S.z;
      a.root.position.set(S.x, 0, S.z);
      const moving = a.active && S.dir !== 0;
      if (moving) {
        const target = Math.atan2(S.hx, S.hz);
        let d = target - a.yaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        a.yaw += d * Math.min(1, dt * 9);
      }
      a.root.rotation.y = a.yaw;
      a.stride += moved;
      if (a.worker) {
        const w = a.worker;
        const k = moving ? a.stride * 4.4 : 0;
        const swing = Math.sin(k) * 0.55 * Math.min(1, moved / Math.max(dt, 1e-3) / 0.6);
        w.legL.rotation.x = swing;
        w.legR.rotation.x = -swing;
        a.body.position.y = Math.abs(Math.sin(k)) * 0.035;
        const carrying = !!w.carton && moving && S.dir === w.carryDir;
        if (w.carton) w.carton.visible = carrying;
        if (carrying) {
          w.armL.rotation.x = w.armR.rotation.x = -1.15;
        } else if (w.beam && !moving && a.active) {
          // واقف يمسح: يرفع الماسح ويومض الشعاع
          w.armL.rotation.x = swing * 0.8;
          w.armR.rotation.x = -1.35 + Math.sin(t * 2.1) * 0.08;
          w.beam.visible = Math.sin(t * 9) > -0.2;
        } else {
          w.armL.rotation.x = -swing * 0.8;
          w.armR.rotation.x = swing * 0.8;
          if (w.beam) w.beam.visible = false;
        }
      }
      if (a.wheels) for (const wh of a.wheels) wh.rotation.x += moved / 0.22;
    }
    beaconMat.opacity = 0.35 + 0.65 * (Math.sin(t * 5) > 0 ? 1 : 0.2);

    // الطرود: تظهر عند الشاحنة، تعبر السير، وتختفي عند منطقة الاستلام (والعكس للصادر)
    for (let i = 0; i < parcelIn + parcelOut; i++) {
      const isIn = i < parcelIn;
      const n = isIn ? parcelIn : parcelOut;
      const k = isIn ? i : i - parcelIn;
      const speed = isIn ? model.belts.in.speed : model.belts.out.speed;
      const u = (((t * speed) / beltLen + k / n) % 1 + 1) % 1;
      const x = isIn ? BELT_IN.x0 - u * beltLen : BELT_OUT.x0 - u * beltLen;
      const z = isIn ? BELT_IN.z : BELT_OUT.z;
      const s = Math.max(0.001, Math.min(1, u / 0.08, (1 - u) / 0.08));
      put(parcels, i, x, 0.54 + 0.2 * s, z, 0.5 * s, 0.4 * s, 0.5 * s);
    }
    parcels.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < sparks.count; i++) {
      const c = curves[Math.floor(i / PER_ARC)];
      const speed = (c.dir === "in" ? model.flowSpeed.in : model.flowSpeed.out) * 0.9;
      const u = (((t * speed) + (i % PER_ARC) / PER_ARC) % 1 + 1) % 1;
      c.curve.getPoint(u, tmpV);
      const s = Math.sin(Math.PI * u);
      put(sparks, i, tmpV.x, tmpV.y, tmpV.z, s, s, s);
    }
    sparks.instanceMatrix.needsUpdate = true;

    if (selected) {
      const a = actors.find((x) => x.id === selected);
      if (a) ring.position.set(a.root.position.x, 0.03, a.root.position.z);
      const p = 1 + Math.sin(t * 3) * 0.06;
      const base = ringScale(selected);
      ring.scale.set(base * p, 1, base * p);
    }
  };

  /* ─────────────── الكاميرا والتحكم ─────────────── */
  const home = new THREE.Vector3();
  const homeTarget = new THREE.Vector3(0, 0.6, 0.6);
  const dirWide = new THREE.Vector3(0.62, 0.58, 0.78).normalize();
  // الشاشات الضيقة (الجوال): ننظر على طول المستودع فيذهب ضلعه الطويل في العمق ويكبر المشهد
  const dirNarrow = new THREE.Vector3(0.78, 0.9, 0.3).normalize();
  let narrow = false;
  const fit = () => {
    const aspect = camera.aspect || 1.6;
    const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    narrow = aspect < 1.05;
    const dist = narrow ? Math.max(30, 21 / (2 * half * aspect)) : Math.max(40, 36 / (2 * half * aspect), 24 / (2 * half));
    home.copy(narrow ? dirNarrow : dirWide).multiplyScalar(dist).add(homeTarget);
    controls.maxDistance = dist * 1.5;
  };

  // العجلة دون Ctrl تمرّر الصفحة؛ Ctrl/⌘ + العجلة أو قرص اللمس يقرّب. يُسجَّل قبل OrbitControls ليسبقه.
  const onWheel = (e: WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey) e.stopImmediatePropagation();
  };
  canvas.addEventListener("wheel", onWheel, { capture: true });

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = !reducedMotion;
  controls.dampingFactor = 0.08;
  controls.minDistance = 12;
  controls.minPolarAngle = 0.35;
  controls.maxPolarAngle = 1.22;
  controls.minAzimuthAngle = -0.35;
  controls.maxAzimuthAngle = 1.75;
  controls.rotateSpeed = 0.6;
  controls.panSpeed = 0.8;
  controls.target.copy(homeTarget);
  controls.autoRotateSpeed = 0.35;
  const setTouchOrbit = (on: boolean) => {
    controls.enabled = !coarse || on;
    canvas.style.touchAction = controls.enabled ? "none" : "pan-y";
  };
  setTouchOrbit(false);

  /* ─────────────── الحجم واللافتات ─────────────── */
  let W = 1;
  let H = 1;
  let tagsDirty = true;
  const resize = () => {
    const r = container.getBoundingClientRect();
    W = Math.max(1, r.width);
    H = Math.max(1, r.height);
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    const pristine = !touched;
    fit();
    if (pristine && introT >= 1) {
      camera.position.copy(home);
      controls.target.copy(homeTarget);
    }
    tagsDirty = true;
    requestRender();
  };
  const anchors = model.anchors.map((a) => ({ id: a.id, at: new THREE.Vector3(...a.at) }));
  const proj = new THREE.Vector3();
  const updateTags = () => {
    const map = opts.tags();
    for (const a of anchors) {
      const el = map.get(a.id);
      if (!el) continue;
      proj.copy(a.at).project(camera);
      const hidden = proj.z > 1 || proj.x < -1.1 || proj.x > 1.1 || proj.y < -1.1 || proj.y > 1.1;
      el.style.transform = `translate3d(${((proj.x + 1) / 2) * W}px, ${((1 - proj.y) / 2) * H}px, 0) translate(-50%, -100%)`;
      el.style.visibility = hidden ? "hidden" : "";
    }
    tagsDirty = false;
  };
  controls.addEventListener("change", () => {
    tagsDirty = true;
    requestRender();
  });

  /* ─────────────── الحلقة ─────────────── */
  let last = 0;
  let sim = reducedMotion ? 0 : 3.2;
  let introT = reducedMotion ? 1 : 0;
  const introFrom = new THREE.Vector3();
  let touched = false;
  let idleSince = performance.now();
  let visible = false;
  let paused = false;
  let running = false;
  let ready = false;
  let pending = 0;
  let slow = 0;
  let frames = 0;

  const frame = (dt: number) => {
    if (introT < 1 && running) {
      introT = Math.min(1, introT + dt / 1.9);
      const e = 1 - Math.pow(1 - introT, 4);
      camera.position.lerpVectors(introFrom, home, e);
      camera.lookAt(controls.target);
      tagsDirty = true;
    } else if (introT >= 1) {
      if (opts.autoTour && !touched && !reducedMotion && running) {
        controls.autoRotate = true;
        const az = controls.getAzimuthalAngle();
        const [lo, hi] = narrow ? [0.9, 1.5] : [0.25, 1.25];
        if (az > hi) controls.autoRotateSpeed = Math.abs(controls.autoRotateSpeed);
        if (az < lo) controls.autoRotateSpeed = -Math.abs(controls.autoRotateSpeed);
      } else controls.autoRotate = false;
      if (controls.update(dt)) tagsDirty = true;
    }
    // حدّ الإزاحة: لا تخرج الكاميرا عن المستودع
    const t = controls.target;
    t.x = THREE.MathUtils.clamp(t.x, -FLOOR.x, FLOOR.x);
    t.z = THREE.MathUtils.clamp(t.z, -FLOOR.z, FLOOR.z);
    t.y = THREE.MathUtils.clamp(t.y, 0, 3);
    if (tagsDirty) updateTags();
    renderer.render(scene, camera);
    if (!ready) {
      ready = true;
      opts.onReady();
    }
  };

  const tick = () => {
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    sim += dt;
    animate(sim, dt);
    frame(dt);
    // دقة تكيفية: إن تجاوز متوسط الإطار ~24ms لثانيتين تنخفض كثافة البكسل
    frames++;
    if (dt > 0.024) slow++;
    if (frames >= 120) {
      if (slow > 70 && dpr > 1) {
        dpr = Math.max(1, dpr - 0.25);
        renderer.setPixelRatio(dpr);
        renderer.setSize(W, H, false);
      }
      frames = slow = 0;
    }
    if (touched && !reducedMotion && performance.now() - idleSince > 12000 && opts.autoTour) touched = false;
  };

  // رسم عند الطلب (موقوف أو تقليل الحركة): يكمل تخميد الكاميرا ثم يسكن
  function requestRender() {
    if (running || pending) return;
    pending = requestAnimationFrame(() => {
      pending = 0;
      const moving = controls.enableDamping && controls.update();
      if (moving) tagsDirty = true;
      if (!running) {
        if (selected) animate(sim, 0);
        frame(0);
      }
      if (moving) requestRender();
    });
  }

  const sync = () => {
    const should = visible && !paused && !reducedMotion && document.visibilityState === "visible";
    if (should && !running) {
      running = true;
      last = performance.now();
      renderer.setAnimationLoop(tick);
    } else if (!should && running) {
      running = false;
      renderer.setAnimationLoop(null);
      if (introT < 1) {
        introT = 1;
        camera.position.copy(home);
      }
      requestRender();
    }
  };

  controls.addEventListener("start", () => {
    touched = true;
    if (introT < 1) introT = 1;
    controls.autoRotate = false;
  });
  controls.addEventListener("end", () => {
    idleSince = performance.now();
  });

  /* ─────────────── الالتقاط ─────────────── */
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const pick = (e: PointerEvent): string | null => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(hits, false)[0];
    return (hit?.object.userData.id as string | undefined) ?? null;
  };
  let down: [number, number] | null = null;
  const onDown = (e: PointerEvent) => {
    down = [e.clientX, e.clientY];
  };
  const onUp = (e: PointerEvent) => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down[0], e.clientY - down[1]);
    down = null;
    if (moved < 6) opts.onPick(pick(e));
  };
  let hoverQueued = false;
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== "mouse" || e.buttons || hoverQueued) return;
    hoverQueued = true;
    requestAnimationFrame(() => {
      hoverQueued = false;
      canvas.style.cursor = pick(e) ? "pointer" : "grab";
    });
  };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointermove", onMove);

  /* ─────────────── المراقبون ─────────────── */
  const io = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    sync();
  }, { rootMargin: "80px" });
  io.observe(container);
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  const onVis = () => sync();
  document.addEventListener("visibilitychange", onVis);
  const onLost = (e: Event) => {
    e.preventDefault();
    opts.onLost();
  };
  canvas.addEventListener("webglcontextlost", onLost);

  resize();
  if (introT < 1) {
    // يبدأ من أعلى وأبعد ثم تنزل الكاميرا إلى مكانها مرة واحدة عند أول ظهور
    introFrom.copy(home).sub(homeTarget).multiplyScalar(1.4).add(homeTarget);
    introFrom.y += 8;
    camera.position.copy(introFrom);
  } else camera.position.copy(home);
  camera.lookAt(homeTarget);
  animate(sim, 0.016);
  requestRender();

  return {
    setPaused(p) {
      paused = p;
      sync();
    },
    resetView() {
      touched = false;
      idleSince = performance.now();
      camera.position.copy(home);
      controls.target.copy(homeTarget);
      controls.update();
      tagsDirty = true;
      requestRender();
    },
    zoom(direction) {
      const off = camera.position.clone().sub(controls.target);
      const len = THREE.MathUtils.clamp(off.length() * (direction > 0 ? 0.8 : 1.25), controls.minDistance, controls.maxDistance);
      camera.position.copy(controls.target).add(off.setLength(len));
      touched = true;
      idleSince = performance.now();
      controls.update();
      tagsDirty = true;
      requestRender();
    },
    select(id) {
      selected = id;
      ring.visible = !!id;
      if (id) {
        const a = actors.find((x) => x.id === id);
        const r = rackById.get(id);
        if (r) ring.position.set(r.x, 0.03, r.z);
        else if (id === "gate:in") ring.position.set(GATE_IN.x - 1.3, 0.03, GATE_IN.z);
        else if (id === "gate:out") ring.position.set(GATE_OUT.x + 1.3, 0.03, GATE_OUT.z);
        else if (a) ring.position.set(a.root.position.x, 0.03, a.root.position.z);
        const s = ringScale(id);
        ring.scale.set(s, 1, s);
      }
      requestRender();
    },
    setTouchOrbit,
    dispose() {
      renderer.setAnimationLoop(null);
      if (pending) cancelAnimationFrame(pending);
      io.disconnect();
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      canvas.removeEventListener("wheel", onWheel, { capture: true });
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("webglcontextlost", onLost);
      controls.dispose();
      for (const g of geoms) g.dispose();
      for (const m of mats.values()) m.dispose();
      hitMat.dispose();
      poolTex.dispose();
      for (const im of [pads, marks, corners, pallets, cartons, parcels, sparks, dashes]) im.dispose();
      renderer.dispose();
    },
  };
}
