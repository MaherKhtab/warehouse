// الفترة في السؤال: «اليوم»، «مبارح»، «هالأسبوع»، «الشهر الماضي»، «بتشرين التاني». أيام المتجر المحلية (YYYY-MM-DD). دالة نقية.
import { normalizeArabic } from "../search/text";

export interface Period {
  from: string;
  to: string;
  /** كما تُقال في الجواب: «اليوم»، «في تشرين الثاني». */
  label: string;
}

const MONTHS: readonly [RegExp, number, string][] = [
  [/كانون (?:ال)?(?:تاني|ثاني)|(?:^| )(?:ب)?يناير/, 1, "كانون الثاني"],
  [/شباط|فبراير/, 2, "شباط"],
  [/(?:^| )(?:ب)?(?:اذار|مارس)/, 3, "آذار"],
  [/نيسان|ابريل(?! )/, 4, "نيسان"],
  [/(?:^| )(?:ب)?(?:ايار|مايو)/, 5, "أيار"],
  [/حزيران|يونيو/, 6, "حزيران"],
  [/(?:^| )(?:ب)?(?:تموز|يوليو)/, 7, "تموز"],
  [/(?:^| )(?:ب)?(?:اب|اغسطس)(?= |$)/, 8, "آب"],
  [/ايلول|سبتمبر/, 9, "أيلول"],
  [/تشرين (?:ال)?اول|اكتوبر/, 10, "تشرين الأول"],
  [/تشرين (?:ال)?(?:تاني|ثاني)|نوفمبر/, 11, "تشرين الثاني"],
  [/كانون (?:ال)?اول|ديسمبر/, 12, "كانون الأول"],
];

const iso = (d: Date) => d.toISOString().slice(0, 10);
const add = (day: string, n: number) => iso(new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000));
const monthEnd = (y: number, m: number) => iso(new Date(Date.UTC(y, m, 0)));
const pad = (n: number) => String(n).padStart(2, "0");

/** null = لم تُذكر فترة. الأسبوع يبدأ السبت كما في المحلات. */
export function periodIn(question: string, today: string): Period | null {
  const q = ` ${normalizeArabic(question)} `;
  const [y, m] = today.split("-").map(Number) as [number, number];
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay(); // 6 = السبت
  const saturday = add(today, -((weekday + 1) % 7));
  if (/ (?:اول امس|اول مبارح|اول امبارح|قبل مبارح|قبل امبارح) /.test(q)) return { from: add(today, -2), to: add(today, -2), label: "أول أمس" };
  if (/ (?:امبارح|مبارح|امس|البارحه) /.test(q)) return { from: add(today, -1), to: add(today, -1), label: "أمس" };
  if (/ (?:ال)?(?:اسبوع|جمعه) (?:ال)?(?:ماضي|ماضيه|فايت|فايته|اللي فات) /.test(q)) return { from: add(saturday, -7), to: add(saturday, -1), label: "الأسبوع الماضي" };
  if (/ (?:ال|هال)?شهر (?:ال)?(?:ماضي|فايت|اللي فات) /.test(q)) {
    const py = m === 1 ? y - 1 : y;
    const pm = m === 1 ? 12 : m - 1;
    return { from: `${py}-${pad(pm)}-01`, to: monthEnd(py, pm), label: "الشهر الماضي" };
  }
  if (/ (?:ال)?سنه (?:ال)?(?:ماضيه|فايته|اللي فاتت) /.test(q)) return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31`, label: "السنة الماضية" };
  if (/ (?:اليوم|لليوم|هلق|هلا|الان) /.test(q)) return { from: today, to: today, label: "اليوم" };
  if (/ (?:ال|هال|بهال|هذا ال)?اسبوع /.test(q)) return { from: saturday, to: today, label: "هذا الأسبوع" };
  for (const [re, month, name] of MONTHS) {
    if (!re.test(q)) continue;
    const year = month > m ? y - 1 : y;
    const end = monthEnd(year, month);
    return { from: `${year}-${pad(month)}-01`, to: end > today ? today : end, label: `في ${name}` };
  }
  if (/ (?:ال|هال|بهال|هذا ال)?شهر /.test(q)) return { from: `${y}-${pad(m)}-01`, to: today, label: "هذا الشهر" };
  if (/ (?:ال|هال|بهال|هذه ال)?سنه /.test(q)) return { from: `${y}-01-01`, to: today, label: "هذه السنة" };
  return null;
}
