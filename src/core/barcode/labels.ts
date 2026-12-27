// محتوى الملصقات: أي رمزية لأي صنف أو موقع، وما يُعرض من نصوص. منطق نقي (بلا رسم).
import { buildGs1 } from "./gs1";
import { isValidGtin } from "./gtin";
import { QR_LOCATION_PREFIX, QR_VARIANT_PREFIX } from "./scan";

export type Symbology = "ean13" | "ean8" | "upca" | "code128" | "qrcode" | "gs1-128";
export type SymbologyChoice = "auto" | "code128" | "qrcode" | "gs1-128";

export const SYMBOLOGY_LABELS: Readonly<Record<SymbologyChoice, string>> = {
  auto: "تلقائي: الأنسب لكل صنف",
  code128: "باركود خطي",
  qrcode: "رمز مربع يُمسح بالهاتف",
  "gs1-128": "باركود مع التشغيلة والصلاحية",
};

export type LabelCode =
  | { ok: true; symbology: Symbology; data: string; humanText: string }
  | { ok: false; error: string };

export interface LabelContent {
  key: string;
  title: string;
  subtitle: string | null;
  price: string | null;
  code: LabelCode;
}

export interface LabelVariantInput {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  price: string;
  attributesText: string | null;
}

export interface LabelLocationInput {
  id: string;
  code: string;
  path: string;
  name: string;
}

export interface LabelOptions {
  symbology: SymbologyChoice;
  showName: boolean;
  showPrice: boolean;
  showAttributes: boolean;
  lotCode?: string;
  expiresOn?: string;
}

const priceFmt = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** الرمزية التجارية المناسبة لطول GTIN. */
function retailCode(barcode: string): LabelCode | null {
  if (!isValidGtin(barcode)) return null;
  if (barcode.length === 13) return { ok: true, symbology: "ean13", data: barcode, humanText: barcode };
  if (barcode.length === 8) return { ok: true, symbology: "ean8", data: barcode, humanText: barcode };
  if (barcode.length === 12) return { ok: true, symbology: "upca", data: barcode, humanText: barcode };
  return { ok: true, symbology: "gs1-128", data: `(01)${barcode}`, humanText: `(01)${barcode}` };
}

export function variantCode(v: LabelVariantInput, opts: LabelOptions): LabelCode {
  switch (opts.symbology) {
    case "qrcode":
      return { ok: true, symbology: "qrcode", data: `${QR_VARIANT_PREFIX}${v.sku}`, humanText: v.sku };
    case "code128": {
      const data = v.barcode ?? v.sku;
      return { ok: true, symbology: "code128", data, humanText: data };
    }
    case "gs1-128": {
      const built = buildGs1({ gtin: v.barcode ?? undefined, lotCode: opts.lotCode, expiresOn: opts.expiresOn });
      return "error" in built
        ? { ok: false, error: built.error }
        : { ok: true, symbology: "gs1-128", data: built.text, humanText: built.text };
    }
    case "auto": {
      const retail = v.barcode ? retailCode(v.barcode) : null;
      if (retail) return retail;
      const data = v.barcode ?? v.sku;
      return { ok: true, symbology: "code128", data, humanText: data };
    }
  }
}

export function variantLabel(v: LabelVariantInput, opts: LabelOptions): LabelContent {
  const price = Number(v.price);
  return {
    key: `v-${v.id}`,
    title: opts.showName ? v.name : v.sku,
    subtitle: opts.showAttributes ? v.attributesText : null,
    price: opts.showPrice && Number.isFinite(price) ? priceFmt.format(price) : null,
    code: variantCode(v, opts),
  };
}

/** ملصقات المواقع: QR افتراضياً (المسح من مسافة وبأي اتجاه)، أو Code 128. */
export function locationLabel(l: LabelLocationInput, opts: LabelOptions): LabelContent {
  const code: LabelCode =
    opts.symbology === "code128"
      ? { ok: true, symbology: "code128", data: l.code, humanText: l.code }
      : { ok: true, symbology: "qrcode", data: `${QR_LOCATION_PREFIX}${l.code}`, humanText: l.path };
  return { key: `l-${l.id}`, title: l.name, subtitle: l.path, price: null, code };
}

// ── ما اختير للطباعة، في الرابط ──
// كل معرّف بأول 10 خانات منه (تكفي للتمييز داخل متجر واحد)، و«all» حين اختير الكل: 600 صنف كانت تتجاوز طول رابط يقبله الخادم.
const short = (id: string) => id.replace(/-/g, "").slice(0, 10).toLowerCase();
/** أقصى ما يُرسل: أكثر منه لا يُطبع في دفعة واحدة أصلاً. */
const MAX_IDS = 600;

export function packIds(ids: readonly string[], total?: number): string {
  if (total !== undefined && total > 0 && ids.length === total) return "all";
  return ids.slice(0, MAX_IDS).map(short).join(",");
}

/** يعيد معرّفات المختار من بين الموجود. يقبل المعرّف الكامل أيضاً (روابط قديمة محفوظة). */
export function unpackIds(raw: string | readonly string[] | undefined, existing: readonly string[]): string[] {
  const parts = (Array.isArray(raw) ? raw : raw ? [raw as string] : []).flatMap((x: string) => x.split(","));
  if (parts.includes("all")) return [...existing];
  const wanted = new Set(parts.filter((x) => /^[0-9a-f-]{10,36}$/i.test(x)).map(short));
  return existing.filter((id) => wanted.has(short(id)));
}
