// GTIN (EAN-8 / UPC-A / EAN-13 / GTIN-14): خانة التحقق والتحقق من صحة الباركود قبل حفظه.

const GTIN_LENGTHS = new Set([8, 12, 13, 14]);
/** باركود داخلي (Code 128): حروف ASCII قابلة للطباعة فقط. */
const INTERNAL_RE = /^[\x20-\x7E]{1,48}$/;

/** خانة التحقق (Mod 10) لجسم GTIN بدون خانته الأخيرة. */
export function gtinCheckDigit(body: string): number {
  if (!/^\d+$/.test(body)) throw new Error("GTIN body must be digits");
  let sum = 0;
  // من اليمين: الأوزان 3,1,3,1...
  for (let i = 0; i < body.length; i++) {
    const digit = Number(body[body.length - 1 - i]);
    sum += digit * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

export function isValidGtin(code: string): boolean {
  if (!/^\d+$/.test(code) || !GTIN_LENGTHS.has(code.length)) return false;
  return gtinCheckDigit(code.slice(0, -1)) === Number(code.at(-1));
}

/** يكمل EAN-13 من 12 خانة بحساب خانة التحقق. */
export function completeEan13(twelveDigits: string): string {
  if (!/^\d{12}$/.test(twelveDigits)) throw new Error("EAN-13 body must be 12 digits");
  return `${twelveDigits}${gtinCheckDigit(twelveDigits)}`;
}

/** GTIN بأي طول → GTIN-14 (لـ GS1-128 ومقارنة الرموز الممسوحة). */
export function toGtin14(code: string): string | null {
  return isValidGtin(code) ? code.padStart(14, "0") : null;
}

export type BarcodeValidation =
  | { ok: true; kind: "gtin" | "internal"; value: string }
  | { ok: false; message: string };

/**
 * باركود رقمي بطول GTIN يجب أن تكون خانة تحققه صحيحة (يمنع أخطاء الإدخال والملصقات غير المقروءة).
 * غير ذلك: رمز داخلي يُطبع بـ Code 128.
 */
export function validateBarcode(raw: string): BarcodeValidation {
  const value = raw.trim();
  if (value === "") return { ok: false, message: "الباركود فارغ" };
  if (/^\d+$/.test(value) && GTIN_LENGTHS.has(value.length)) {
    return isValidGtin(value)
      ? { ok: true, kind: "gtin", value }
      : { ok: false, message: "رقم الباركود غير صالح: خانة التحقق لا تطابق (EAN/UPC)" };
  }
  if (!INTERNAL_RE.test(value)) {
    return { ok: false, message: "الباركود الداخلي يقبل حروفاً لاتينية وأرقاماً ورموزاً قياسية فقط (حتى 48)" };
  }
  return { ok: true, kind: "internal", value };
}
