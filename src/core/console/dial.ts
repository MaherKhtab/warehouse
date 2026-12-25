// هندسة «القرص»: نظام الزبون قرص ساعة. كل علامة ميزة حقيقية، والأقسام مفصولة بفراغ ثابت.
// الزوايا بالدرجات من أعلى القرص باتجاه عقارب الساعة. دالة نقية: تُحسب على الخادم وتُختبر رقمياً (لا تتداخل علامتان).

export const DIAL = {
  size: 344,
  /** نصف قطر العلامات: من الداخل إلى الخارج. */
  inner: 116,
  outer: 148,
  /** امتداد العلامة التي ستتغيّر إلى الخارج. */
  reach: 10,
  tick: 13,
  /** حلقة الموجة الصوتية. */
  wave: 104,
  hub: 56,
} as const;

export interface DialTick {
  readonly id: string;
  readonly group: number;
  readonly angle: number;
}

/**
 * توزيع العلامات: لكل عنصر حصة متساوية من القرص، وبين كل قسمين فراغ. عرض العلامة ثابت ما وسعها مكانها،
 * ويضيق بالتناسب حين تكثر (قرص الزبائن في الصفحة الأولى).
 */
export function dialTicks(groups: readonly (readonly string[])[], gap = 7): { ticks: DialTick[]; width: number } {
  const used = groups.filter((g) => g.length > 0);
  const total = used.reduce((n, g) => n + g.length, 0);
  if (total === 0) return { ticks: [], width: DIAL.tick };
  // قسم واحد = دائرة كاملة بلا فراغ؛ وكثرة العلامات تصغّر الفراغ حتى لا يأكل القرص
  const space = used.length > 1 ? Math.min(gap, 120 / used.length) : 0;
  const step = (360 - space * used.length) / total;
  const ticks: DialTick[] = [];
  let at = space / 2;
  groups.forEach((g, group) => {
    if (g.length === 0) return;
    for (const id of g) {
      ticks.push({ id, group, angle: Math.round((at + step / 2) * 1000) / 1000 });
      at += step;
    }
    at += space;
  });
  // عرض القوس عند الحافة الداخلية (الأضيق) مع فراغ لا يقل عن 30%
  const arc = 2 * Math.PI * DIAL.inner * (step / 360);
  return { ticks, width: Math.round(Math.min(DIAL.tick, arc * 0.7) * 100) / 100 };
}

/** أقصر دوران من زاوية إلى أخرى (العقرب لا يلف القرص كله ليصل إلى جاره). */
export function shortestTurn(from: number, to: number): number {
  const d = ((to - from) % 360 + 540) % 360 - 180;
  return from + d;
}

/** ترتيب زيارة العقرب للعلامات: باتجاه واحد من موضعه الحالي، فلا يتردد بينها. */
export function visitOrder(from: number, angles: readonly number[]): number[] {
  const base = ((from % 360) + 360) % 360;
  return [...angles].sort((a, b) => ((a - base + 360) % 360) - ((b - base + 360) % 360));
}
