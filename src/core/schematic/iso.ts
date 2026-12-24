// هندسة «الرسم المفكَّك»: إسقاط متساوي القياس (30°) نقي بلا DOM، يُستخدم في كل مخططات المنتج.
// x يمتد نحو أسفل اليمين، y نحو أسفل اليسار، z إلى الأعلى. كل الأشكال مضلعات SVG محسوبة هنا.

const COS = Math.cos(Math.PI / 6);
const SIN = 0.5;

export interface Point {
  x: number;
  y: number;
}

export function project(x: number, y: number, z: number): Point {
  return { x: round((x - y) * COS), y: round((x + y) * SIN - z) };
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

export function points(list: readonly Point[]): string {
  return list.map((p) => `${p.x},${p.y}`).join(" ");
}

export interface Faces {
  top: string;
  /** الوجه المطل على اليسار (y الأكبر). */
  left: string;
  /** الوجه المطل على اليمين (x الأكبر). */
  right: string;
}

/** متوازي مستطيلات من (x,y,z) بأبعاد w×d وارتفاع h: الأوجه الثلاثة المرئية. */
export function box(x: number, y: number, z: number, w: number, d: number, h: number): Faces {
  const t = z + h;
  return {
    top: points([project(x, y, t), project(x + w, y, t), project(x + w, y + d, t), project(x, y + d, t)]),
    left: points([project(x, y + d, t), project(x + w, y + d, t), project(x + w, y + d, z), project(x, y + d, z)]),
    right: points([project(x + w, y, t), project(x + w, y + d, t), project(x + w, y + d, z), project(x + w, y, z)]),
  };
}

/** ارتفاع لوغاريتمي مقيَّد: رقم كبير واحد لا يسحق البقية، والصفر يبقى صفراً. */
export function logHeight(value: number, max: number, tallest: number): number {
  if (!(value > 0) || !(max > 0)) return 0;
  return round(Math.max(tallest * 0.12, (Math.log10(value + 1) / Math.log10(max + 1)) * tallest));
}

export interface Cell {
  x: number;
  y: number;
  w: number;
  d: number;
}

/**
 * يوزّع n خلية على لوح W×D في شبكة، بهامش بين الخلايا. الترتيب من الخلف إلى الأمام (ترتيب الرسم الصحيح).
 */
export function gridCells(n: number, W: number, D: number, gap: number): Cell[] {
  if (n <= 0) return [];
  const cols = Math.min(n, Math.ceil(Math.sqrt((n * W) / D)));
  const rows = Math.ceil(n / cols);
  const w = (W - gap * (cols + 1)) / cols;
  const d = (D - gap * (rows + 1)) / rows;
  const cells: Cell[] = [];
  for (let i = 0; i < n; i++) {
    const c = i % cols;
    const r = Math.floor(i / cols);
    cells.push({ x: round(gap + c * (w + gap)), y: round(gap + r * (d + gap)), w: round(w), d: round(d) });
  }
  return cells.sort((a, b) => a.x + a.y - (b.x + b.y));
}

/** حدود رسمة طبقات: لوح W×D، عدد طبقات، المسافة بينها، وأعلى مجسّم فوق اللوح العلوي. */
export function sceneBounds(W: number, D: number, layers: number, gap: number, tallest: number, thickness: number) {
  const left = project(0, D, 0).x;
  const right = project(W, 0, 0).x;
  const top = project(0, 0, (layers - 1) * gap + tallest).y;
  const bottom = project(W, D, -thickness).y;
  return { minX: left, minY: top, width: round(right - left), height: round(bottom - top) };
}
