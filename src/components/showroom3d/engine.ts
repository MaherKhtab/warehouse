// معرض «منزلي» ثلاثي الأبعاد: طاولة عرض دوّارة عليها قطع منزلية مرسومة إجرائياً (طنجرة، مقلاة، صحون، كوب،
// علبة زجاجية، مزهرية، غلاية، خلاط، وطقم سفرة) بألوان الكتالوج التجريبي الحقيقية.
// التفاعل: سحب لتدوير الطاولة (بقصور ذاتي)، ونقر/لمس قطعة لاختيارها فتدور للأمام وترتفع.
// الأداء: لا رسم إلا والمشهد ظاهر والتبويب نشط؛ يتوقف تماماً حين يسكن (وعند تقليل الحركة لا دوران تلقائي)،
// ودقة الشاشة محدودة وتنخفض تلقائياً إن ثقل الإطار. لا يُستورد إلا كسولاً من Showroom3D.
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import type { ShowcaseItem, ShowcaseShape } from "@/core/showroom";

export interface ShowroomHandle {
  select(sku: string | null): void;
  rotateBy(radians: number): void;
  setPaused(paused: boolean): void;
  dispose(): void;
}

export interface ShowroomOptions {
  canvas: HTMLCanvasElement;
  container: HTMLElement;
  items: readonly ShowcaseItem[];
  reducedMotion: boolean;
  coarse: boolean;
  onSelect(sku: string | null): void;
  onContextLost(): void;
}

const RADIUS = 2.55;
const TAU = Math.PI * 2;

/** فرق زاوية في المدى [-π, π]. */
function angleDelta(a: number, b: number): number {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

function mat(color: THREE.ColorRepresentation, opts: Partial<THREE.MeshPhysicalMaterialParameters> = {}): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({ color, roughness: 0.45, metalness: 0, ...opts });
}

/** مجسم دوراني من مقطع (نصف قطر، ارتفاع). */
function lathe(points: readonly [number, number][], material: THREE.Material, segments = 48): THREE.Mesh {
  const geo = new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segments);
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function handle(radius: number, tube: number, material: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 12, 32, Math.PI), material);
  m.castShadow = true;
  return m;
}

const GOLD = () => mat("#c9a24a", { metalness: 0.9, roughness: 0.3 });
const STEEL = () => mat("#d5dade", { metalness: 1, roughness: 0.22 });
const DARK = () => mat("#2a2a2e", { roughness: 0.55 });
const GLASS = () =>
  mat("#e8f4f6", { transmission: 0.92, thickness: 0.12, roughness: 0.06, ior: 1.45, transparent: true, opacity: 0.55 });

function plate(color: string, r = 0.5): THREE.Group {
  const g = new THREE.Group();
  const porcelain = mat(color, { roughness: 0.18, clearcoat: 0.8, clearcoatRoughness: 0.15 });
  g.add(lathe([[0, 0], [r * 0.55, 0], [r * 0.6, 0.012], [r * 0.62, 0.03], [r * 0.9, 0.05], [r, 0.085], [r * 0.98, 0.095], [r * 0.88, 0.07], [r * 0.6, 0.045], [0, 0.04]], porcelain));
  const rim = new THREE.Mesh(new THREE.TorusGeometry(r * 0.985, 0.008, 6, 64), GOLD());
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.09;
  g.add(rim);
  return g;
}

function cup(color: string): THREE.Group {
  const g = new THREE.Group();
  const porcelain = mat(color, { roughness: 0.18, clearcoat: 0.8 });
  const saucer = plate(color, 0.32);
  g.add(saucer);
  const body = lathe([[0, 0.06], [0.14, 0.06], [0.17, 0.1], [0.2, 0.3], [0.21, 0.36], [0.195, 0.36], [0.185, 0.3], [0.155, 0.11], [0, 0.1]], porcelain);
  g.add(body);
  const h = handle(0.07, 0.016, porcelain);
  h.rotation.z = -Math.PI / 2;
  h.position.set(0.22, 0.22, 0);
  g.add(h);
  return g;
}

/** يبني مجسم القطعة بحسب شكلها. ارتفاع القاعدة 0. */
function buildShape(shape: ShowcaseShape, swatches: readonly string[]): THREE.Group {
  const c = swatches[0] ?? "#cccccc";
  const g = new THREE.Group();
  switch (shape) {
    case "pot": {
      const enamel = mat(c, { roughness: 0.6, clearcoat: 0.3 });
      g.add(lathe([[0, 0.02], [0.5, 0.02], [0.56, 0.06], [0.58, 0.5], [0.6, 0.52], [0.56, 0.53], [0.55, 0.08], [0, 0.07]], enamel));
      // غطاء زجاجي بحافة ستانلس ومقبض
      const lid = lathe([[0.6, 0.53], [0.45, 0.6], [0.2, 0.65], [0, 0.66]], GLASS(), 40);
      g.add(lid);
      const knob = lathe([[0, 0.66], [0.07, 0.66], [0.08, 0.7], [0.05, 0.74], [0, 0.745]], DARK(), 24);
      g.add(knob);
      for (const side of [-1, 1]) {
        const h = handle(0.08, 0.025, DARK());
        h.rotation.set(0, side > 0 ? 0 : Math.PI, Math.PI / 2);
        h.position.set(side * 0.62, 0.42, 0);
        g.add(h);
      }
      break;
    }
    case "pan": {
      const body = mat(c, { roughness: 0.65 });
      g.add(lathe([[0, 0.02], [0.5, 0.02], [0.56, 0.05], [0.62, 0.2], [0.6, 0.21], [0.53, 0.07], [0, 0.06]], body));
      const stick = new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 0.6, 6, 12), DARK());
      stick.rotation.z = Math.PI / 2 - 0.15;
      stick.position.set(0.95, 0.24, 0);
      stick.castShadow = true;
      g.add(stick);
      break;
    }
    case "plate": {
      for (let i = 0; i < 4; i++) {
        const p = plate(c);
        p.position.y = i * 0.07;
        g.add(p);
      }
      break;
    }
    case "cup":
      g.add(cup(c));
      break;
    case "jar": {
      g.add(lathe([[0, 0], [0.32, 0], [0.34, 0.03], [0.34, 0.62], [0.3, 0.66], [0.3, 0.68], [0, 0.68]], GLASS()));
      const contents = lathe([[0, 0.02], [0.3, 0.02], [0.3, 0.4], [0, 0.4]], mat("#b88a4a", { roughness: 0.9 }), 32);
      g.add(contents);
      const lid = lathe([[0, 0.68], [0.33, 0.68], [0.34, 0.74], [0.3, 0.77], [0, 0.77]], mat("#7a8f6a", { roughness: 0.5 }), 40);
      g.add(lid);
      break;
    }
    case "vase": {
      const glaze = mat(c, { roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.1 });
      g.add(lathe([[0, 0], [0.22, 0], [0.32, 0.12], [0.36, 0.35], [0.3, 0.6], [0.16, 0.82], [0.14, 0.95], [0.19, 1.05], [0.17, 1.06], [0.12, 0.96], [0, 0.95]], glaze));
      break;
    }
    case "kettle": {
      const body = mat(c, { metalness: c === "#26262a" ? 0.2 : 1, roughness: c === "#26262a" ? 0.5 : 0.2 });
      const base = lathe([[0, 0], [0.4, 0], [0.42, 0.06], [0, 0.06]], DARK(), 40);
      g.add(base);
      g.add(lathe([[0, 0.06], [0.4, 0.06], [0.43, 0.2], [0.42, 0.55], [0.32, 0.8], [0.18, 0.86], [0, 0.87]], body));
      const lid = lathe([[0, 0.87], [0.17, 0.87], [0.12, 0.93], [0, 0.94]], DARK(), 24);
      g.add(lid);
      const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.08, 0.4, 16), body);
      spout.rotation.z = -0.85;
      spout.position.set(0.5, 0.55, 0);
      spout.castShadow = true;
      g.add(spout);
      const h = handle(0.26, 0.04, DARK());
      h.rotation.z = Math.PI / 2;
      h.position.set(-0.4, 0.5, 0);
      g.add(h);
      break;
    }
    case "blender": {
      const housing = mat(c, { roughness: 0.35, clearcoat: 0.5 });
      g.add(lathe([[0, 0], [0.36, 0], [0.38, 0.05], [0.33, 0.34], [0, 0.34]], housing, 6));
      const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 20), STEEL());
      dial.rotation.x = Math.PI / 2;
      dial.position.set(0, 0.17, 0.33);
      g.add(dial);
      g.add(lathe([[0, 0.34], [0.2, 0.34], [0.3, 0.95], [0.32, 1.02], [0, 1.02]], GLASS(), 6));
      g.add(lathe([[0, 1.02], [0.33, 1.02], [0.33, 1.08], [0, 1.08]], DARK(), 6));
      const juice = lathe([[0, 0.36], [0.19, 0.36], [0.24, 0.66], [0, 0.66]], mat("#e0884f", { roughness: 0.4, transparent: true, opacity: 0.85 }), 6);
      g.add(juice);
      break;
    }
    case "set": {
      for (let i = 0; i < 3; i++) {
        const p = plate(c);
        p.position.y = i * 0.07;
        g.add(p);
      }
      const bowl = plate(c, 0.36);
      bowl.position.y = 0.24;
      g.add(bowl);
      const a = cup(c);
      a.scale.setScalar(0.85);
      a.position.set(0.18, 0.33, 0.05);
      g.add(a);
      break;
    }
  }
  return g;
}

export function createShowroomEngine(opts: ShowroomOptions): ShowroomHandle {
  const { canvas, container, items, reducedMotion, coarse } = opts;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  let dpr = Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 1.75);
  renderer.setPixelRatio(dpr);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;

  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 60);
  let pitch = 0.42;
  const camDist = 8.6;
  const placeCamera = () => {
    camera.position.set(0, Math.sin(pitch) * camDist + 0.6, Math.cos(pitch) * camDist);
    camera.lookAt(0, 0.55, 0);
  };
  placeCamera();

  // إضاءة دافئة: سماء كريمية وأرض طينية، وشمس جانبية بظل ناعم، وحافة باردة خفيفة
  scene.add(new THREE.HemisphereLight("#fff3e3", "#8a5a3c", 0.7));
  const sun = new THREE.DirectionalLight("#ffe2c2", 2.4);
  sun.position.set(-4, 7, 5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(coarse ? 1024 : 2048, coarse ? 1024 : 2048);
  sun.shadow.camera.left = -5;
  sun.shadow.camera.right = 5;
  sun.shadow.camera.top = 5;
  sun.shadow.camera.bottom = -5;
  sun.shadow.bias = -0.0004;
  sun.shadow.radius = 4;
  scene.add(sun);
  const rim = new THREE.DirectionalLight("#cfe3ff", 0.8);
  rim.position.set(5, 3, -6);
  scene.add(rim);

  // ظل على «الأرض» الشفافة + طاولة عرض خشبية دوّارة
  const ground = new THREE.Mesh(new THREE.CircleGeometry(9, 48), new THREE.ShadowMaterial({ opacity: 0.16 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.32;
  ground.receiveShadow = true;
  scene.add(ground);

  const turntable = new THREE.Group();
  scene.add(turntable);
  const wood = mat("#c4925f", { roughness: 0.55, clearcoat: 0.4, clearcoatRoughness: 0.4 });
  const top = new THREE.Mesh(new THREE.CylinderGeometry(3.7, 3.75, 0.18, 96), wood);
  top.position.y = -0.09;
  top.receiveShadow = true;
  top.castShadow = true;
  turntable.add(top);
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.3, 0.14, 96), mat("#8f5f37", { roughness: 0.7 }));
  skirt.position.y = -0.25;
  turntable.add(skirt);
  const inlay = new THREE.Mesh(new THREE.RingGeometry(1.15, 1.2, 96), mat("#e8c9a0", { roughness: 0.4 }));
  inlay.rotation.x = -Math.PI / 2;
  inlay.position.y = 0.002;
  turntable.add(inlay);

  // القطع موزعة على دائرة؛ كل قطعة على قاعدة صغيرة، والزاوية ثابتة لتدوير الطاولة إليها
  interface Slot {
    sku: string;
    angle: number;
    group: THREE.Group;
    model: THREE.Group;
    lift: number;
  }
  const slots: Slot[] = items.map((item, i) => {
    const angle = (i / items.length) * TAU;
    const group = new THREE.Group();
    group.position.set(Math.sin(angle) * RADIUS, 0, Math.cos(angle) * RADIUS);
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.76, 0.08, 48), mat("#f4e8d8", { roughness: 0.5 }));
    pedestal.position.y = 0.04;
    pedestal.receiveShadow = true;
    group.add(pedestal);
    const model = buildShape(item.shape, item.swatches);
    model.position.y = 0.08;
    // تحجيم موحّد تقريبي حتى لا تطغى قطعة على أخرى
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const s = Math.min(1.25 / Math.max(size.x, size.z), 1.25 / Math.max(size.y, 0.3), 1.35);
    model.scale.setScalar(s);
    model.userData.sku = item.sku;
    group.add(model);
    group.userData.sku = item.sku;
    turntable.add(group);
    return { sku: item.sku, angle, group, model, lift: 0 };
  });

  // ── حالة الحركة ──
  let rotation = 0;
  let velocity = 0;
  let target: number | null = null;
  let selected: string | null = null;
  let paused = false;
  let visible = true;
  let raf = 0;
  let last = performance.now();
  let slowFrames = 0;
  const AUTO = reducedMotion ? 0 : 0.12; // راديان/ثانية

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const pick = (clientX: number, clientY: number): string | null => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObjects(slots.map((s) => s.group), true)[0];
    let o: THREE.Object3D | null = hit?.object ?? null;
    while (o && !o.userData.sku) o = o.parent;
    return (o?.userData.sku as string | undefined) ?? null;
  };

  const resize = () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // الشاشات الضيقة: ابتعاد بسيط حتى تبقى الطاولة كاملة
    camera.fov = w / h < 1 ? 46 : 34;
    camera.updateProjectionMatrix();
    wake();
  };

  const settled = () => !dragging && target === null && Math.abs(velocity) < 0.0005 && AUTO === 0 && slots.every((s) => Math.abs(s.lift - (s.sku === selected ? 1 : 0)) < 0.001);

  const frame = (now: number) => {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!dragging) {
      if (target !== null) {
        const d = angleDelta(rotation, target);
        rotation += d * Math.min(1, dt * 6);
        if (Math.abs(d) < 0.002) {
          rotation = target;
          target = null;
        }
        velocity = 0;
      } else {
        rotation += velocity;
        velocity *= Math.pow(0.04, dt); // قصور ذاتي يخبو
        if (!selected) rotation += AUTO * dt;
      }
    }
    turntable.rotation.y = rotation;
    for (const s of slots) {
      const want = s.sku === selected ? 1 : 0;
      s.lift += (want - s.lift) * Math.min(1, dt * 8);
      s.model.position.y = 0.08 + s.lift * 0.28;
      if (s.sku === selected && !reducedMotion) s.model.rotation.y += dt * 0.6;
    }
    renderer.render(scene, camera);
    // دقة أقل إن ثقل الإطار باستمرار (أجهزة ضعيفة)
    if (dt > 0.034) slowFrames++;
    else slowFrames = Math.max(0, slowFrames - 1);
    if (slowFrames > 45 && dpr > 1) {
      dpr = Math.max(1, dpr - 0.25);
      renderer.setPixelRatio(dpr);
      resize();
      slowFrames = 0;
    }
    if (!paused && visible && !settled()) raf = requestAnimationFrame(frame);
  };

  function wake() {
    if (!raf && !paused && visible) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
  }

  // ── السحب والنقر ──
  let dragging = false;
  let downX = 0;
  let downY = 0;
  let lastX = 0;
  let moved = 0;
  const onDown = (e: PointerEvent) => {
    dragging = true;
    target = null;
    downX = lastX = e.clientX;
    downY = e.clientY;
    moved = 0;
    canvas.setPointerCapture(e.pointerId);
    wake();
  };
  const onMove = (e: PointerEvent) => {
    if (dragging) {
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      moved = Math.max(moved, Math.hypot(e.clientX - downX, e.clientY - downY));
      const step = (dx / Math.max(320, canvas.clientWidth)) * Math.PI * 1.6;
      rotation += step;
      velocity = step;
      pitch = Math.min(0.75, Math.max(0.18, pitch + (e.movementY || 0) * 0.002));
      placeCamera();
      wake();
    } else if (!coarse) {
      canvas.style.cursor = pick(e.clientX, e.clientY) ? "pointer" : "grab";
    }
  };
  const onUp = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    if (moved < 6) {
      const sku = pick(e.clientX, e.clientY);
      api.select(sku === selected ? null : sku);
      opts.onSelect(selected);
    }
    wake();
  };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);

  const ro = new ResizeObserver(resize);
  ro.observe(container);
  const io = new IntersectionObserver(([e]) => {
    visible = Boolean(e?.isIntersecting) && document.visibilityState === "visible";
    if (visible) wake();
  });
  io.observe(container);
  const onVis = () => {
    visible = document.visibilityState === "visible";
    if (visible) wake();
  };
  document.addEventListener("visibilitychange", onVis);
  const onLost = (e: Event) => {
    e.preventDefault();
    opts.onContextLost();
  };
  canvas.addEventListener("webglcontextlost", onLost);

  const api: ShowroomHandle = {
    select(sku) {
      selected = sku && slots.some((s) => s.sku === sku) ? sku : null;
      const slot = slots.find((s) => s.sku === selected);
      // القطعة المختارة تدور إلى الأمام (نحو الكاميرا على +z)
      if (slot) target = rotation + angleDelta(rotation, -slot.angle);
      wake();
    },
    rotateBy(radians) {
      target = null;
      velocity = 0;
      rotation += radians;
      wake();
    },
    setPaused(p) {
      paused = p;
      if (!p) wake();
    },
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("webglcontextlost", onLost);
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          const m = o.material as THREE.Material | THREE.Material[];
          for (const x of Array.isArray(m) ? m : [m]) x.dispose();
        }
      });
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
    },
  };

  resize();
  wake();
  return api;
}
