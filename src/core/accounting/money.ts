// مبالغ دقيقة بلا أرقام عشرية عائمة: bigint بوحدات 1/10000 (مطابق لـ numeric(18,4) في قاعدة البيانات).
// التقريب نصف بعيداً عن الصفر، مثل round(numeric, n) في PostgreSQL، فتتطابق حسابات الخادم والقاعدة.
// ملاحظة: هدف البناء ES2017 لا يقبل صيغة 10n، فالثوابت تُبنى بـ BigInt().
import { DomainError } from "../db/errors";

export const MONEY_SCALE = 4;
/** أقصى خانات سعر الصرف (numeric(20,10)). */
export const RATE_SCALE = 10;

const ZERO = BigInt(0);
const ONE = BigInt(1);
const TWO = BigInt(2);
const TEN = BigInt(10);

function pow10(n: number): bigint {
  return TEN ** BigInt(n);
}

const DECIMAL_RE = /^(-)?(\d{1,16})(?:\.(\d+))?$/;

/** يحوّل نصاً عشرياً إلى bigint بمقياس scale. يرفض الخانات الزائدة بدل تقريبها بصمت. */
export function parseDecimal(value: string | number, scale: number, label = "المبلغ"): bigint {
  const raw = typeof value === "number" ? (Number.isFinite(value) ? String(value) : "") : value.trim();
  const m = DECIMAL_RE.exec(raw);
  if (!m) throw new DomainError("VALIDATION", `${label} غير صالح`);
  const frac = (m[3] ?? "").replace(/0+$/, "");
  if (frac.length > scale) throw new DomainError("VALIDATION", `${label} يتجاوز ${scale} خانات عشرية`);
  const n = BigInt(m[2]!) * pow10(scale) + (frac ? BigInt(frac.padEnd(scale, "0")) : ZERO);
  return m[1] ? -n : n;
}

/** مبلغ بمقياس 4 (يقبل نصوص numeric من قاعدة البيانات مثل "100.0000"). */
export function parseMoney(value: string | number, label?: string): bigint {
  return parseDecimal(value, MONEY_SCALE, label);
}

/** قسمة بتقريب نصف بعيداً عن الصفر. */
function divRound(n: bigint, d: bigint): bigint {
  const q = n / d;
  const r = n % d;
  const absR = r < ZERO ? -r : r;
  if (absR * TWO >= d) return n < ZERO ? q - ONE : q + ONE;
  return q;
}

/** يقرّب مبلغاً (مقياس 4) إلى خانات العملة، ويبقيه بمقياس 4. */
export function roundMoney(m: bigint, decimals: number): bigint {
  if (decimals >= MONEY_SCALE) return m;
  const f = pow10(MONEY_SCALE - decimals);
  return divRound(m, f) * f;
}

/** هل للمبلغ خانات أكثر مما تسمح به العملة؟ */
export function exceedsDecimals(m: bigint, decimals: number): boolean {
  return roundMoney(m, decimals) !== m;
}

/** نص بعدد خانات ثابت: formatMoney(15000, 2) → "1.50". */
export function formatMoney(m: bigint, decimals = MONEY_SCALE): string {
  const r = roundMoney(m, decimals);
  const neg = r < ZERO;
  const abs = neg ? -r : r;
  const units = abs / pow10(MONEY_SCALE);
  const frac = abs % pow10(MONEY_SCALE);
  const fracText = decimals > 0 ? `.${frac.toString().padStart(MONEY_SCALE, "0").slice(0, decimals)}` : "";
  return `${neg ? "-" : ""}${units.toString()}${fracText}`;
}

/** round(|amount| × rate, decimals) — المبلغ الأجنبي إلى العملة الأساسية، بمقياس 4. */
export function convertToBase(amount: bigint, rate: string | number, decimals: number): bigint {
  const r = parseDecimal(rate, RATE_SCALE, "سعر الصرف");
  if (r <= ZERO) throw new DomainError("VALIDATION", "سعر الصرف يجب أن يكون موجباً");
  const abs = amount < ZERO ? -amount : amount;
  // abs (مقياس 4) × r (مقياس 10) = مقياس 14 → خانات العملة → مقياس 4
  const atDecimals = divRound(abs * r, pow10(MONEY_SCALE + RATE_SCALE - decimals));
  return atDecimals * pow10(MONEY_SCALE - decimals);
}

export function sumMoney(values: Iterable<bigint>): bigint {
  let total = ZERO;
  for (const v of values) total += v;
  return total;
}

export function isZero(m: bigint): boolean {
  return m === ZERO;
}

export function isPositive(m: bigint): boolean {
  return m > ZERO;
}
