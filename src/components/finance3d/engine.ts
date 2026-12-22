// محرك المجسّم المالي (three.js): لكل شهر عمودان — المبيعات والمصروفات — على قوس هادئ،
// وقرص الربح فوقهما (أخضر للربح، أحمر للخسارة). الأعمدة تنمو عند الظهور، والكاميرا تدور ببطء
// (تتوقف مع «تقليل الحركة»). الاختيار من الأزرار خارج اللوحة؛ المحرك يعرض فقط.
import {
  AmbientLight,
  BoxGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from "three";

export interface FinanceMonth {
  month: string;
  sales: number;
  expenses: number;
  profit: number;
}

export interface FinanceHandle {
  select(index: number | null): void;
  dispose(): void;
}

const SALES = new Color("#14b8a6");
const EXPENSES = new Color("#f59e0b");
const PROFIT = new Color("#10b981");
const LOSS = new Color("#f43f5e");
const IDLE = new Color("#cbd5e1");

export function createFinanceEngine(opts: {
  canvas: HTMLCanvasElement;
  container: HTMLElement;
  months: readonly FinanceMonth[];
  reducedMotion: boolean;
  onContextLost?: () => void;
}): FinanceHandle {
  const { canvas, container, months, reducedMotion } = opts;
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const scene = new Scene();
  const camera = new PerspectiveCamera(38, 1, 0.1, 200);

  scene.add(new AmbientLight(0xffffff, 0.75));
  const sun = new DirectionalLight(0xffffff, 1.35);
  sun.position.set(6, 14, 10);
  scene.add(sun);

  const max = Math.max(1, ...months.flatMap((m) => [m.sales, m.expenses]));
  const world = new Group();
  scene.add(world);

  // أرضية دائرية ناعمة
  const floor = new Mesh(new CircleGeometry(11, 64), new MeshBasicMaterial({ color: "#e9f1f4" }));
  floor.rotation.x = -Math.PI / 2;
  world.add(floor);

  const box = new BoxGeometry(0.55, 1, 0.55);
  const disc = new CylinderGeometry(0.42, 0.42, 0.08, 32);
  const n = months.length;
  const arc = Math.PI * 0.95;
  const radius = 7;
  const columns: { sales: Mesh; expenses: Mesh; profit: Mesh; hS: number; hE: number; base: number }[] = [];

  months.forEach((m, i) => {
    const angle = n === 1 ? 0 : -arc / 2 + (arc * i) / (n - 1);
    const g = new Group();
    // من اليمين (الأقدم) إلى اليسار (الأحدث) كقراءة العربية
    g.position.set(-Math.sin(angle) * radius, 0, -Math.cos(angle) * radius + radius * 0.55);
    g.rotation.y = angle;
    // مقياس جذري: شهر استثنائي لا يسحق بقية الأشهر
    const h = (v: number) => Math.max(0.04, Math.sqrt(Math.max(v, 0) / max) * 4.2);
    const hS = h(m.sales);
    const hE = h(m.expenses);
    const sales = new Mesh(box, new MeshStandardMaterial({ color: SALES, roughness: 0.35, metalness: 0.15 }));
    const expenses = new Mesh(box, new MeshStandardMaterial({ color: EXPENSES, roughness: 0.4, metalness: 0.1 }));
    sales.position.x = -0.33;
    expenses.position.x = 0.33;
    const idle = m.sales === 0 && m.expenses === 0 && m.profit === 0;
    const tone = idle ? IDLE : m.profit >= 0 ? PROFIT : LOSS;
    const profit = new Mesh(disc, new MeshStandardMaterial({ color: tone, emissive: tone, emissiveIntensity: idle ? 0 : 0.35, roughness: 0.3 }));
    if (idle) profit.scale.set(0.6, 1, 0.6);
    g.add(sales, expenses, profit);
    world.add(g);
    columns.push({ sales, expenses, profit, hS, hE, base: Math.max(hS, hE) });
  });

  let selected: number | null = null;
  function paint() {
    columns.forEach((c, i) => {
      const dim = selected !== null && selected !== i;
      for (const mesh of [c.sales, c.expenses]) {
        const mat = mesh.material as MeshStandardMaterial;
        mat.opacity = dim ? 0.28 : 1;
        mat.transparent = dim;
        mat.emissive = selected === i ? (mesh === c.sales ? SALES : EXPENSES) : new Color(0);
        mat.emissiveIntensity = selected === i ? 0.28 : 0;
      }
      (c.profit.material as MeshStandardMaterial).opacity = dim ? 0.25 : 1;
      (c.profit.material as MeshStandardMaterial).transparent = dim;
    });
  }

  function resize() {
    const w = container.clientWidth;
    const h = container.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(h, 1);
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  const start = performance.now();
  let frame = 0;
  let visible = true;
  const io = new IntersectionObserver(([e]) => {
    visible = !!e?.isIntersecting;
    if (visible) loop();
  });
  io.observe(container);

  const ease = (t: number) => 1 - Math.pow(1 - Math.min(Math.max(t, 0), 1), 3);
  function loop() {
    cancelAnimationFrame(frame);
    const t = (performance.now() - start) / 1000;
    columns.forEach((c, i) => {
      const g = reducedMotion ? 1 : ease((t - i * 0.06) / 1.1);
      c.sales.scale.y = c.hS * g;
      c.expenses.scale.y = c.hE * g;
      c.sales.position.y = (c.hS * g) / 2;
      c.expenses.position.y = (c.hE * g) / 2;
      c.profit.position.y = c.base * g + 0.35 + (reducedMotion ? 0 : Math.sin(t * 1.6 + i) * 0.06);
    });
    const orbit = reducedMotion ? 0 : Math.sin(t * 0.12) * 0.35;
    camera.position.set(Math.sin(orbit) * 16.5, 9.5, Math.cos(orbit) * 16.5 + 3);
    camera.lookAt(0, 1.2, 1.5);
    renderer.render(scene, camera);
    const growing = t < 1.1 + n * 0.06;
    if (visible && (!reducedMotion || growing)) frame = requestAnimationFrame(loop);
  }
  loop();

  const onLost = (e: Event) => {
    e.preventDefault();
    opts.onContextLost?.();
  };
  canvas.addEventListener("webglcontextlost", onLost);

  return {
    select(index) {
      selected = index;
      paint();
      if (reducedMotion) renderer.render(scene, camera);
    },
    dispose() {
      cancelAnimationFrame(frame);
      ro.disconnect();
      io.disconnect();
      canvas.removeEventListener("webglcontextlost", onLost);
      box.dispose();
      disc.dispose();
      floor.geometry.dispose();
      scene.traverse((o) => {
        const mat = (o as Mesh).material as MeshStandardMaterial | undefined;
        mat?.dispose?.();
      });
      renderer.dispose();
    },
  };
}
