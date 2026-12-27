// تحويل رمز ممسوح (ماسح USB يكتب الرمز ثم Enter) إلى صنف أو موقع.
// يعمل محلياً على القوائم المحمّلة في الصفحة، فيعمل دون اتصال أيضاً.
import { fixKeyboardLayout, latinDigits } from "../../lib/numbers";
import { parseGs1 } from "./gs1";
import { toGtin14 } from "./gtin";

/** بادئات رموز QR الداخلية (لا تحمل معرّف المتجر: البحث يتم داخل المتجر النشط فقط). */
export const QR_VARIANT_PREFIX = "wh:v:";
export const QR_LOCATION_PREFIX = "wh:l:";

export interface ScanVariant {
  id: string;
  sku: string;
  barcode: string | null;
  label: string;
}

export interface ScanLocation {
  id: string;
  code: string;
  path: string;
}

export type ScanResult =
  | { type: "variant"; variant: ScanVariant; lotCode?: string; expiresOn?: string; serialNumber?: string }
  | { type: "location"; location: ScanLocation }
  | { type: "unknown"; code: string };

/** يزيل معرّف الرمزية الذي تضيفه بعض الماسحات (]C1 / ]E0 / ]Q1 ...). */
function stripSymbologyId(raw: string): string {
  return raw.replace(/^\][A-Za-z]\d/, "");
}

/**
 * الرمز كما قرأه الماسح. إن كانت لغة لوحة المفاتيح عربية وصل «لاخء-6040» بدل BOX-6040 أو «٦٢٩» بدل 629:
 * يُعاد إلى أصله ثم يُبحث عنه، فلا يُقال للمستخدم «رمز غير معروف» عن صنف عنده.
 */
export function resolveScan(raw: string, data: { variants: readonly ScanVariant[]; locations: readonly ScanLocation[] }): ScanResult {
  const first = resolveCode(raw, data);
  if (first.type !== "unknown") return first;
  for (const again of new Set([latinDigits(raw), fixKeyboardLayout(raw) ?? raw])) {
    if (again === raw) continue;
    const r = resolveCode(again, data);
    if (r.type !== "unknown") return r;
  }
  return first;
}

function resolveCode(
  raw: string,
  data: { variants: readonly ScanVariant[]; locations: readonly ScanLocation[] },
): ScanResult {
  const original = raw.trim();
  if (!original) return { type: "unknown", code: original };

  // SSCC بصيغة GS1-128 «(00)» — ملصق طبلية/كرتونة: رمز الحاوية في المواقع هو SSCC نفسه
  const sscc = /^(?:\][A-Za-z]\d)?(?:\(00\)|00)(\d{18})$/.exec(original.replace(/\s+/g, ""));
  if (sscc) {
    const location = data.locations.find((l) => l.code === sscc[1]);
    if (location) return { type: "location", location };
  }

  // GS1-128 (قبل إزالة ]C1 لأن parseGs1 يتعامل معها)
  const gs1 = parseGs1(original);
  if (gs1?.gtin) {
    const target = toGtin14(gs1.gtin);
    const variant = data.variants.find((v) => v.barcode && toGtin14(v.barcode) === target);
    if (variant) {
      return {
        type: "variant",
        variant,
        lotCode: gs1.lotCode,
        expiresOn: gs1.expiresOn,
        serialNumber: gs1.serialNumber,
      };
    }
    return { type: "unknown", code: original };
  }

  const code = stripSymbologyId(original);
  const lower = code.toLowerCase();
  if (lower.startsWith(QR_VARIANT_PREFIX)) {
    const sku = code.slice(QR_VARIANT_PREFIX.length).toUpperCase();
    const variant = data.variants.find((v) => v.sku.toUpperCase() === sku);
    return variant ? { type: "variant", variant } : { type: "unknown", code };
  }
  if (lower.startsWith(QR_LOCATION_PREFIX)) {
    const locCode = code.slice(QR_LOCATION_PREFIX.length).toUpperCase();
    const location = data.locations.find((l) => l.code.toUpperCase() === locCode);
    return location ? { type: "location", location } : { type: "unknown", code };
  }

  // باركود مطابق تماماً، أو GTIN بطول مختلف (مثل UPC-A مقابل EAN-13 بصفر بادئ)
  const gtin14 = toGtin14(code);
  const byBarcode = data.variants.find(
    (v) => v.barcode !== null && (v.barcode === code || (gtin14 !== null && toGtin14(v.barcode) === gtin14)),
  );
  if (byBarcode) return { type: "variant", variant: byBarcode };

  const upper = code.toUpperCase();
  const bySku = data.variants.find((v) => v.sku.toUpperCase() === upper);
  if (bySku) return { type: "variant", variant: bySku };

  const byLocation = data.locations.find((l) => l.code.toUpperCase() === upper);
  if (byLocation) return { type: "location", location: byLocation };

  return { type: "unknown", code };
}

/** الرمز الصافي مما قرأه الماسح: ملصق QR داخلي، أو GS1-128، أو باركود عادي. لخانات البحث التي تقبل المسح. */
export function plainCode(raw: string): string {
  const s = raw.trim();
  const gtin = parseGs1(s)?.gtin;
  if (gtin) return gtin;
  const code = stripSymbologyId(s);
  const lower = code.toLowerCase();
  for (const prefix of [QR_VARIANT_PREFIX, QR_LOCATION_PREFIX]) if (lower.startsWith(prefix)) return code.slice(prefix.length);
  return code;
}
