// التواريخ والأوقات كما يقرؤها زبون سوري: «26 كانون الأول 2026، 11:04 ص» بأرقام لاتينية كبقية الموقع، وبتوقيت المحل.
// الخادم يعمل بتوقيت غرينتش: بلا منطقة صريحة تتأخر كل ساعة معروضة ثلاث ساعات، ويختلف نص الخادم عن المتصفح.

export const LOCALE = "ar-SY-u-nu-latn";
/** المنطقة الافتراضية حيث لا إعداد للمتجر. */
export const DEFAULT_TZ = "Asia/Damascus";

const cache = new Map<string, Intl.DateTimeFormat>();
function formatter(kind: string, tz: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${kind}|${tz}`;
  let f = cache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(LOCALE, { ...options, timeZone: tz });
    cache.set(key, f);
  }
  return f;
}
const toDate = (v: Date | string | number) => (v instanceof Date ? v : new Date(v));

/** «26 كانون الأول 2026». */
export function formatDay(v: Date | string | number, tz = DEFAULT_TZ): string {
  return formatter("day", tz, { day: "numeric", month: "long", year: "numeric" }).format(toDate(v));
}

/** «11:04 ص». */
export function formatTime(v: Date | string | number, tz = DEFAULT_TZ): string {
  return formatter("time", tz, { hour: "numeric", minute: "2-digit" }).format(toDate(v));
}

/** «26 كانون الأول، 11:04 ص» — والسنة تظهر حين تختلف عن سنة اليوم. */
export function formatDateTime(v: Date | string | number, tz = DEFAULT_TZ, now: Date | number = Date.now()): string {
  const d = toDate(v);
  const year = formatter("year", tz, { year: "numeric" });
  const sameYear = year.format(d) === year.format(toDate(now));
  const day = sameYear ? formatter("short", tz, { day: "numeric", month: "long" }).format(d) : formatDay(d, tz);
  return `${day}، ${formatTime(d, tz)}`;
}

const ZONES: Readonly<Record<string, string>> = {
  "Asia/Damascus": "دمشق",
  "Asia/Riyadh": "الرياض",
  "Asia/Beirut": "بيروت",
  "Asia/Amman": "عمّان",
  "Asia/Baghdad": "بغداد",
  "Asia/Dubai": "دبي",
  "Europe/Istanbul": "إسطنبول",
  "Europe/Berlin": "برلين",
  "Africa/Cairo": "القاهرة",
};
/** «توقيت دمشق» بدل Asia/Damascus. */
export function zoneLabel(tz: string): string {
  return `توقيت ${ZONES[tz] ?? tz.split("/").pop()!.replace(/_/g, " ")}`;
}
