// هندسة «التدفّق الحيّ»: مسارات بيزييه من الداخلين (يمين) إلى المركز ثم الخارجين (يسار) — نقية ومختبرة.
export interface FlowLane {
  label: string;
  /** عدد حقيقي (حركات، مبالغ…). الصفر = مسار ساكن بلا نقاط. */
  value: number;
  /** كيف يُكتب الرقم (الافتراضي: بفواصل). */
  text?: string;
  href?: string;
}
export interface FlowModel {
  inputs: readonly FlowLane[];
  outputs: readonly FlowLane[];
  center: { value: string; label: string };
  /** أعمدة داخل المركز (أرصدة المواقع، مبيعات الأشهر…). */
  bars: readonly number[];
}
export type Pt = readonly [number, number];
export interface LanePath {
  points: readonly [Pt, Pt, Pt, Pt];
  width: number;
  /** عدد النقاط المضيئة على المسار. */
  dots: number;
  incoming: boolean;
}

/** نسبة لوغاريتمية 0..1 من الأكبر: رقم كبير لا يسحق غيره. */
export function share(value: number, max: number): number {
  if (!(value > 0) || !(max > 0)) return 0;
  return Math.min(1, Math.log10(value + 1) / Math.log10(max + 1));
}

/** موضع المسار i من n على الارتفاع (0..1). */
export const laneY = (i: number, n: number) => (i + 0.5) / n;

export function buildPaths(m: FlowModel, W: number, H: number, chip: number, r: number): LanePath[] {
  const cx = W / 2;
  const cy = H / 2;
  const max = Math.max(...m.inputs.map((l) => l.value), ...m.outputs.map((l) => l.value), 0);
  const side = (lanes: readonly FlowLane[], incoming: boolean) =>
    lanes.map((l, i): LanePath => {
      const s = share(l.value, max);
      const dir = incoming ? 1 : -1;
      const edge = cx + dir * (W / 2 - chip);
      const y = laneY(i, lanes.length) * H;
      const spread = lanes.length > 1 ? (i / (lanes.length - 1) - 0.5) * r * 1.1 : 0;
      const inner = cx + dir * Math.sqrt(Math.max(r * r - spread * spread, 0));
      const pull = (edge - inner) * 0.5;
      const outer: Pt[] = [[edge, y], [edge - pull, y], [inner + pull, cy + spread], [inner, cy + spread]];
      const p = (incoming ? outer : [...outer].reverse()) as [Pt, Pt, Pt, Pt];
      return { points: p, width: 3 + s * Math.min(22, H * 0.055), dots: Math.round(s * 11), incoming };
    });
  return [...side(m.inputs, true), ...side(m.outputs, false)];
}

export function at(p: readonly [Pt, Pt, Pt, Pt], t: number): [number, number] {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return [a * p[0][0] + b * p[1][0] + c * p[2][0] + d * p[3][0], a * p[0][1] + b * p[1][1] + c * p[2][1] + d * p[3][1]];
}

/** مسرحان بنفس الرسم: عريض وضيق (إحداثيات ثابتة يشترك فيها SVG الخادم ولوحة النقاط). */
export const STAGES = {
  wide: { W: 1000, H: 540, chip: 0.19, R: 178 },
  narrow: { W: 400, H: 340, chip: 0.25, R: 72 },
} as const;
export type StageId = keyof typeof STAGES;

/** تدريج حلقة القياس: 90 خطاً، وكل تاسع بارز. */
export function ringTicks(cx: number, cy: number, r: number): { d: string; major: boolean }[] {
  return Array.from({ length: 90 }, (_, i) => {
    const a = (i / 90) * Math.PI * 2;
    const major = i % 9 === 0;
    const o = r * (major ? 1.1 : 1.06);
    const p = (k: number) => `${(cx + Math.cos(a) * k).toFixed(1)} ${(cy + Math.sin(a) * k).toFixed(1)}`;
    return { d: `M${p(r * 1.01)}L${p(o)}`, major };
  });
}
