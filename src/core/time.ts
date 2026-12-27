// توقيت المستودع: لوحة الأرصفة ومواعيد الشاحنات تُعرض وتُدخل بالمنطقة الزمنية للمستودع (لا بتوقيت الخادم أو المتصفح).
// APP_TIMEZONE (افتراضياً Asia/Damascus). الحساب بـ Intl فقط — بلا مكتبات.
import { DEFAULT_TZ, LOCALE } from "../lib/format";

export const WAREHOUSE_TZ = process.env.APP_TIMEZONE || DEFAULT_TZ;

function parts(d: Date, tz: string): Record<string, number> {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  return Object.fromEntries(f.formatToParts(d).filter((p) => p.type !== "literal").map((p) => [p.type, Number(p.value)]));
}

/** فرق المنطقة عن UTC بالدقائق في لحظة معينة (موجب شرق غرينتش). */
export function tzOffsetMinutes(at: Date, tz: string = WAREHOUSE_TZ): number {
  const p = parts(at, tz);
  const asUtc = Date.UTC(p.year as number, (p.month as number) - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60_000);
}

/** "YYYY-MM-DDTHH:MM" بتوقيت المستودع → لحظة UTC. */
export function zonedToUtc(local: string, tz: string = WAREHOUSE_TZ): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) return null;
  const guess = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!);
  const first = guess - tzOffsetMinutes(new Date(guess), tz) * 60_000;
  // تصحيح ثانٍ عند حدود التوقيت الصيفي
  return new Date(guess - tzOffsetMinutes(new Date(first), tz) * 60_000);
}

/** اليوم المحلي "YYYY-MM-DD" للحظة. */
export function zonedDay(at: Date, tz: string = WAREHOUSE_TZ): string {
  const p = parts(at, tz);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** دقائق منذ منتصف الليل المحلي. */
export function zonedMinutes(at: Date, tz: string = WAREHOUSE_TZ): number {
  const p = parts(at, tz);
  return (p.hour as number) * 60 + (p.minute as number);
}

export function formatZonedTime(at: Date, tz: string = WAREHOUSE_TZ): string {
  return new Intl.DateTimeFormat(LOCALE, { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);
}
