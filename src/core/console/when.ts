// الأوقات كما تُقال، بتوقيت دمشق. تُنسَّق على الخادم وتصل إلى المتصفح نصاً: لا اختلاف بين الاثنين عند الترطيب.
import { dayMonth } from "../customization-snapshot";
import { counted } from "./ops";

const DAY = 86_400_000;
const DAY_KEY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Damascus" });
const CLOCK = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Damascus", hour12: false });
const FULL_DAY = new Intl.DateTimeFormat("ar-SY-u-nu-latn", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Damascus" });

const dayKey = (d: Date) => DAY_KEY.format(d);
const asDate = (at: string | Date) => (typeof at === "string" ? new Date(at) : at);

/** «اليوم»، «أمس»، ثم التاريخ. */
export function dayLabel(at: string | Date, now: Date): string {
  const key = dayKey(asDate(at));
  if (key === dayKey(now)) return "اليوم";
  if (key === dayKey(new Date(now.getTime() - DAY))) return "أمس";
  return dayMonth(at);
}

/** «14:05». */
export const clock = (at: string | Date): string => CLOCK.format(asDate(at));

/** «الجمعة، 25 كانون الأول». */
export const fullDay = (at: Date): string => FULL_DAY.format(at);

/** منذ متى، بكلمة أو كلمتين: «الآن»، «5 د»، «3 س»، «أمس»، «4 أيام»، «أسبوعان»، «شهر». */
export function ago(at: string | Date, now: Date): string {
  const ms = now.getTime() - asDate(at).getTime();
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 2) return "الآن";
  if (minutes < 60) return `${minutes} د`;
  if (dayKey(asDate(at)) === dayKey(now)) return `${Math.floor(minutes / 60)} س`;
  const days = Math.max(1, Math.round((Date.parse(dayKey(now)) - Date.parse(dayKey(asDate(at)))) / DAY));
  if (days === 1) return "أمس";
  if (days < 14) return counted(days, "يوم", "يومان", "أيام", "يوماً");
  if (days < 60) return counted(Math.round(days / 7), "أسبوع", "أسبوعان", "أسابيع", "أسبوعاً");
  return counted(Math.round(days / 30), "شهر", "شهران", "أشهر", "شهراً");
}
