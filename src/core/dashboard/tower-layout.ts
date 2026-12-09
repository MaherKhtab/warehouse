// برج المراقبة — «حلقة المستودع»: منطق نقي يحوّل أرقام التشغيل الحقيقية إلى هندسة حلقة مغلقة.
// لماذا حلقة؟ لأن البضاعة تدخل من الأرصفة وتخرج من الأرصفة نفسها: الدورة الفعلية للمستودع مغلقة.
// - كل محطة دائرة على الحلقة، قطرها لوغاريتمي من طابورها الحقيقي، ولا تتداخل محطتان أبداً (مُتحقَّق رقمياً في الاختبار).
// - كل قوس بين محطتين يحمل طروداً عددها = التدفق الحقيقي في الفترة (محدود بطول القوس)، وسرعتها من معدل التدفق اليومي.
// - الطرد يدور حول المركز فقط (transform: rotate) — لا حساب في كل إطار.
// الإحداثيات مادية (الرسم مخطط هندسي لا نص)، والدوران عكس عقارب الساعة: أعلى الحلقة يتحرك من اليمين لليسار كقراءة العربية.

export type StationKey = "dock" | "receive" | "putaway" | "storage" | "pick" | "pack" | "ship";

export const STATION_ORDER: readonly StationKey[] = ["dock", "receive", "putaway", "storage", "pick", "pack", "ship"];

export interface StationData {
  key: StationKey;
  /** طابور المحطة الحالي (شاحنات، وحدات، مهام، سطور...). */
  value: number;
}

export interface TowerData {
  days: number;
  stations: StationData[];
  /** التدفق على القوس من المحطة i إلى التالية (الأخيرة تعود إلى الأرصفة) خلال الفترة. */
  flows: Record<StationKey, number>;
}

export const RING = {
  /** نصف قطر الحلقة كنسبة من عرض المسرح المربع. */
  radius: 37,
  center: 50,
  /** أصغر وأكبر قطر لمحطة (% من العرض). الأكبر ≤ 0.8 × الوتر بين محطتين متجاورتين. */
  minNode: 12,
  maxNode: 21,
  parcel: 1.5,
  maxParcels: 7,
  /** أقل مسافة بين طردين = 1.4 × حجم الطرد. */
  gapFactor: 1.4,
} as const;

const STEP = (2 * Math.PI) / STATION_ORDER.length;

export interface StationLayout {
  key: StationKey;
  value: number;
  /** زاوية المحطة بالدرجات من الأعلى، موجبة مع عقارب الساعة (المحطات تتقدم عكسها). */
  angle: number;
  x: number;
  y: number;
  /** القطر % من العرض. */
  size: number;
  /** طابور بلا أي تدفق خارج منه في الفترة — المحطة متوقفة وتستحق الانتباه. */
  stalled: boolean;
}

export interface ArcLayout {
  from: StationKey;
  to: StationKey;
  flow: number;
  /** زاوية بداية ونهاية مسار الطرود (درجات) — بين حافتي المحطتين لا مركزيهما. */
  startAngle: number;
  endAngle: number;
  /** سماكة القوس (وحدات viewBox 0..100). */
  thickness: number;
  durationMs: number;
  /** أطوار الطرود 0..1 على القوس. */
  phases: number[];
  /** مسار SVG للقوس كاملاً بين مركزي المحطتين (يُرسم تحت المحطات). */
  path: string;
}

export interface TowerLayout {
  stations: StationLayout[];
  arcs: ArcLayout[];
  /** نصف قطر قرص القراءة في المركز (% من العرض) — لا يلامس أي محطة. */
  coreRadius: number;
  radius: number;
  parcel: number;
}

const round = (n: number, d = 3) => Math.round(n * 10 ** d) / 10 ** d;

export function nodeSize(value: number, maxValue: number): number {
  if (value <= 0) return RING.minNode;
  const t = Math.log10(value + 1) / Math.log10(Math.max(maxValue, 1) + 1);
  return round(RING.minNode + (RING.maxNode - RING.minNode) * Math.min(1, t));
}

/** نقطة على الحلقة لزاوية بالدرجات (0 = الأعلى، موجبة مع عقارب الساعة). */
export function ringPoint(angleDeg: number, r: number = RING.radius): { x: number; y: number } {
  const a = (angleDeg * Math.PI) / 180;
  return { x: round(RING.center + r * Math.sin(a)), y: round(RING.center - r * Math.cos(a)) };
}

export function arcThickness(flow: number): number {
  return round(Math.min(2.6, Math.max(0.7, 0.7 + 0.75 * Math.log10(flow + 1))));
}

/** مدة دورة الطرد على قوسه: الأكثر تدفقاً يومياً أسرع. */
export function arcDuration(flow: number, days: number): number {
  const perDay = flow / Math.max(days, 1);
  return Math.round(Math.min(9000, Math.max(2400, 9000 - 2800 * Math.log10(perDay * 10 + 1))));
}

/** أكبر عدد طرود يتسع له القوس دون تداخل (طول القوس بين حافتي المحطتين). */
export function arcCapacity(sweepDeg: number): number {
  const length = (Math.abs(sweepDeg) * Math.PI * RING.radius) / 180 - RING.parcel;
  return Math.max(0, Math.floor(length / (RING.gapFactor * RING.parcel)));
}

export function layoutTower(data: TowerData): TowerLayout {
  const values = new Map(data.stations.map((s) => [s.key, s.value]));
  const maxValue = Math.max(0, ...data.stations.map((s) => s.value));
  const stations: StationLayout[] = STATION_ORDER.map((key, i) => {
    const angle = round((-i * STEP * 180) / Math.PI); // عكس عقارب الساعة
    const value = values.get(key) ?? 0;
    return { key, value, angle, ...ringPoint(angle), size: nodeSize(value, maxValue), stalled: value > 0 && (data.flows[key] ?? 0) === 0 };
  });
  const arcs: ArcLayout[] = stations.map((s, i) => {
    const next = stations[(i + 1) % stations.length] as StationLayout;
    const flow = data.flows[s.key] ?? 0;
    // حافة المحطة على الحلقة: زاوية نصف القطر ÷ نصف قطر الحلقة
    const edge = (d: number) => ((2 * Math.asin(d / 2 / (2 * RING.radius))) * 180) / Math.PI;
    // الطرد يبدأ وينتهي خارج المحطة كاملاً: نصف قطرها + حجم الطرد + هامش
    const clear = (d: number) => edge(d + 2 * RING.parcel + 1);
    const startAngle = round(s.angle - clear(s.size));
    const endAngle = round(s.angle - (STEP * 180) / Math.PI + clear(next.size));
    const tokens = Math.min(flow, RING.maxParcels, arcCapacity(endAngle - startAngle));
    const a = ringPoint(s.angle);
    const b = ringPoint(next.angle);
    return {
      from: s.key,
      to: next.key,
      flow,
      startAngle,
      endAngle,
      thickness: arcThickness(flow),
      durationMs: arcDuration(flow, data.days),
      phases: Array.from({ length: tokens }, (_, k) => round(k / tokens)),
      // sweep-flag 0 = عكس عقارب الساعة في إحداثيات SVG
      path: `M ${a.x} ${a.y} A ${RING.radius} ${RING.radius} 0 0 0 ${b.x} ${b.y}`,
    };
  });
  const coreRadius = round(RING.radius - RING.maxNode / 2 - 3.5);
  return { stations, arcs, coreRadius, radius: RING.radius, parcel: RING.parcel };
}

/** زاوية الطرد عند زمن نسبي τ من دورته (للرسم الثابت دون JS وللتحقق). */
export function parcelAngle(arc: Pick<ArcLayout, "startAngle" | "endAngle">, phase: number, tau = 0): number {
  const p = (phase + tau) % 1;
  return round(arc.startAngle + (arc.endAngle - arc.startAngle) * p);
}
