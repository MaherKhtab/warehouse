// حساب الفاتورة قبل حفظها، بقواعد قاعدة البيانات نفسها (app.acc_post_invoice و app.acc_save_quote):
// خصم السطر، ثم خصم الفاتورة موزعاً على السطور بنسبتها، ثم الضريبة شاملة أو مضافة، والتقريب نصف بعيداً عن الصفر.
// فالإجمالي الذي يراه المستخدم وهو يكتب هو الذي سيُحفظ. وحدة نقية للمتصفح والخادم.
import { formatMoney, parseDecimal, parseMoney } from "./money";

export interface DraftLine {
  quantity: string;
  unitPrice: string;
  discount?: string;
  /** نسبة الضريبة (11 = 11%). */
  taxRate?: string;
  priceIncludesTax?: boolean;
}

export interface DraftTotals {
  /** إجمالي كل سطر بعد خصمه وقبل خصم الفاتورة والضريبة؛ null = السطر غير مكتمل. */
  lines: (string | null)[];
  gross: string;
  discount: string;
  tax: string;
  total: string;
  /** الخصم أكبر من المجموع. */
  overDiscounted: boolean;
}

const ZERO = BigInt(0);
const TWO = BigInt(2);
const UNIT = BigInt(10) ** BigInt(4);

/** n ÷ d مقرَّباً مرة واحدة إلى خانات العملة (الناتج بمقياس المبالغ 4). */
function ratio(n: bigint, d: bigint, decimals: number): bigint {
  const step = BigInt(10) ** BigInt(4 - Math.min(decimals, 4));
  const by = d * step;
  const q = n / by;
  const r = n % by;
  return ((r < ZERO ? -r : r) * TWO >= by ? (n < ZERO ? q - BigInt(1) : q + BigInt(1)) : q) * step;
}

function read(value: string | undefined): bigint | null {
  if (!value?.trim()) return ZERO;
  try {
    const m = parseMoney(value);
    return m < ZERO ? null : m;
  } catch {
    return null;
  }
}

export function draftTotals(lines: readonly DraftLine[], invoiceDiscount: string, decimals: number): DraftTotals {
  const rows = lines.map((l) => {
    const q = read(l.quantity);
    const p = read(l.unitPrice);
    const d = read(l.discount);
    if (q === null || p === null || d === null || q === ZERO || !l.unitPrice.trim()) return null;
    const gross = ratio(q * p, UNIT, decimals);
    let rate = ZERO;
    try {
      rate = l.taxRate ? parseDecimal(l.taxRate, 4) : ZERO;
    } catch {
      // نسبة غير مقروءة: بلا ضريبة في المعاينة
    }
    return { gross, discount: d, after: gross - d, rate, inclusive: l.priceIncludesTax === true };
  });
  const full = rows.filter((r) => r !== null);
  const base = full.reduce((s, r) => s + r.after, ZERO);
  const off = read(invoiceDiscount) ?? ZERO;
  let given = ZERO;
  let tax = ZERO;
  let net = ZERO;
  full.forEach((r, i) => {
    const share = off === ZERO || base === ZERO ? ZERO : i === full.length - 1 ? off - given : ratio(off * r.after, base, decimals);
    given += share;
    const after = r.after - share;
    // الضريبة: rate بمقياس 4، فالمئة = 100 × 10^4
    const hundred = BigInt(100) * UNIT;
    const t = r.inclusive ? ratio(after * r.rate, hundred + r.rate, decimals) : ratio(after * r.rate, hundred, decimals);
    tax += t;
    net += r.inclusive ? after - t : after;
  });
  const lineOff = full.reduce((s, r) => s + r.discount, ZERO);
  return {
    lines: rows.map((r) => (r ? formatMoney(r.after, decimals) : null)),
    gross: formatMoney(full.reduce((s, r) => s + r.gross, ZERO), decimals),
    discount: formatMoney(lineOff + given, decimals),
    tax: formatMoney(tax, decimals),
    total: formatMoney(net + tax, decimals),
    overDiscounted: off > base || full.some((r) => r.after < ZERO),
  };
}
