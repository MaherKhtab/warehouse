// تحويل جدول (من Excel أو CSV) إلى أصناف جاهزة للاستيراد — منطق نقي يُستخدم في المتصفح (المعاينة) والخادم (التحقق).
// كل صف = نسخة (رمز/باركود/سعر/كمية)، والصفوف بنفس الاسم تصبح نسخاً لمنتج واحد (مثل ألوان طنجرة واحدة).

import { normalizeCategory } from "./catalog-board";
import { validateCustomValues, type CustomFieldDef, type CustomValue, type TenantCustomization } from "./customization";

export type ImportField =
  | "name"
  | "variant"
  | "sku"
  | "barcode"
  | "category"
  | "brand"
  | "unit"
  | "price"
  | "cost"
  | "qty"
  | "reorder"
  | "color"
  | "size"
  | "material";

export const IMPORT_FIELD_LABELS: Readonly<Record<ImportField, string>> = {
  name: "الاسم",
  variant: "النسخة",
  sku: "الرمز",
  barcode: "الباركود",
  category: "التصنيف",
  brand: "العلامة",
  unit: "الوحدة",
  price: "سعر البيع",
  cost: "التكلفة",
  qty: "الكمية",
  reorder: "حد الطلب",
  color: "اللون",
  size: "المقاس",
  material: "المادة",
};

/** أسماء الأعمدة المقبولة (بعد التطبيع): عربية وإنجليزية وما يكتبه الناس عادة. */
const SYNONYMS: Readonly<Record<ImportField, readonly string[]>> = {
  name: ["الاسم", "اسم الصنف", "الصنف", "اسم المنتج", "المنتج", "البيان", "name", "product", "item", "title"],
  variant: ["النسخه", "الوصف", "التفاصيل", "variant", "option"],
  sku: ["الرمز", "رمز الصنف", "الكود", "كود", "رقم الصنف", "sku", "code", "item code"],
  barcode: ["الباركود", "باركود", "رمز الباركود", "barcode", "ean", "gtin", "upc"],
  category: ["التصنيف", "الفئه", "القسم", "المجموعه", "category", "group"],
  brand: ["العلامه", "العلامه التجاريه", "الماركه", "الشركه", "brand", "manufacturer"],
  unit: ["الوحده", "وحده القياس", "unit", "uom"],
  price: ["السعر", "سعر البيع", "البيع", "price", "sale price", "retail"],
  cost: ["التكلفه", "سعر الشراء", "الشراء", "الكلفه", "cost", "purchase price"],
  qty: ["الكميه", "الرصيد", "العدد", "المخزون", "qty", "quantity", "stock", "on hand"],
  reorder: ["حد الطلب", "حد اعاده الطلب", "الحد الادني", "reorder", "reorder point", "min"],
  color: ["اللون", "color", "colour"],
  size: ["المقاس", "القياس", "الحجم", "السعه", "size", "capacity"],
  material: ["الماده", "الخامه", "material"],
};

function normHeader(s: string): string {
  return s
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[_\-:*()]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** رقم العمود لكل حقل معروف من صف العناوين (أول تطابق يفوز). */
export function mapHeaders(headers: readonly string[]): Partial<Record<ImportField, number>> {
  const map: Partial<Record<ImportField, number>> = {};
  headers.forEach((h, i) => {
    const n = normHeader(h);
    if (!n) return;
    for (const field of Object.keys(SYNONYMS) as ImportField[]) {
      if (map[field] !== undefined) continue;
      if (SYNONYMS[field].some((s) => normHeader(s) === n)) {
        map[field] = i;
        return;
      }
    }
  });
  return map;
}

/** «١٢٫٥» أو «12,5» أو «1,250.50» → رقم، أو null. */
export function parseNumber(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  let s = raw
    .trim()
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, ".")
    .replace(/٬/g, ",")
    .replace(/[^\d.,-]/g, "");
  if (!s) return null;
  if (s.includes(",") && s.includes(".")) s = s.replace(/,/g, "");
  else if (/^-?\d+,\d{1,3}$/.test(s) && !/^-?\d{1,3}(,\d{3})+$/.test(s)) s = s.replace(",", ".");
  else s = s.replace(/,/g, "");
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export interface ImportRow {
  /** رقم السطر في الملف (للرسائل). */
  line: number;
  name: string;
  variant: string | null;
  sku: string;
  barcode: string | null;
  category: string | null;
  brand: string | null;
  unit: string | null;
  price: number | null;
  cost: number | null;
  qty: number;
  reorder: number | null;
  color: string | null;
  size: string | null;
  material: string | null;
  /** قيم الخانات المخصصة لهذا المتجر، بعد التحقق: للصنف (من أول سطر فيه قيمة) وللنسخة. */
  custom: { template: Record<string, CustomValue>; variant: Record<string, CustomValue> };
}

export interface ImportIssue {
  line: number;
  message: string;
}

export const MAX_IMPORT_ROWS = 3000;
const SKU_RE = /^[A-Za-z0-9][A-Za-z0-9._\-/]{0,63}$/;

// التصدير يضع ' قبل = + - @ حتى لا يقرأها Excel صيغة: تُزال عند العودة
const text = (row: readonly string[], i: number | undefined): string => (i === undefined ? "" : (row[i] ?? "").trim().replace(/^'(?=[=+\-@])/, ""));

// ── الخانات المخصصة ──

/** خانات المتجر التي تصير أعمدة (الصنف والنسخة). خانتان بالاسم نفسه: تُميَّز خانة النسخة. */
export function customColumns(c: TenantCustomization): { field: CustomFieldDef; header: string }[] {
  const fields = c.customFields.filter((f) => f.active && (f.form === "template" || f.form === "variant"));
  const known = new Set(Object.values(SYNONYMS).flat().map(normHeader));
  return fields.map((field) => {
    const clash = known.has(normHeader(field.label)) || fields.some((o) => o !== field && normHeader(o.label) === normHeader(field.label));
    return { field, header: clash ? `${field.label} (${field.form === "variant" ? "نسخة" : "صنف"} إضافي)` : field.label };
  });
}

const YES = new Set(["نعم", "1", "true", "yes", "صح", "✓", "x"]);
const NO = new Set(["لا", "0", "false", "no", "خطا"]);

/** خلية Excel ← قيمة خام تناسب نوع الخانة (التحقق بعدها). ما لا يُفهم يبقى نصاً فيُرفض برسالته. */
function cellValue(f: CustomFieldDef, raw: string): unknown {
  switch (f.type) {
    case "number":
    case "integer":
      return parseNumber(raw) ?? raw;
    case "boolean": {
      const v = normHeader(raw);
      return YES.has(v) ? true : NO.has(v) ? false : raw;
    }
    case "select":
      return f.options.find((o) => normHeader(o.label) === normHeader(raw) || o.value === raw)?.value ?? raw;
    case "date": {
      // Excel يخزّن التاريخ عدد أيام منذ 1899-12-30
      if (/^\d{5}(?:\.\d+)?$/.test(raw)) return new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(raw)) * 86_400_000).toISOString().slice(0, 10);
      const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(raw);
      return dmy ? `${dmy[3]}-${dmy[2]!.padStart(2, "0")}-${dmy[1]!.padStart(2, "0")}` : raw;
    }
    default:
      return raw;
  }
}

/**
 * يحوّل الجدول (الصف الأول عناوين) إلى صفوف استيراد مع أخطاء كل سطر.
 * الرمز الناقص يُولَّد من الباركود أو من رقم السطر؛ والرموز والباركودات المكررة داخل الملف خطأ.
 */
export function buildImportRows(
  grid: readonly (readonly string[])[],
  customization: TenantCustomization = { settings: [], customFields: [] },
): { rows: ImportRow[]; issues: ImportIssue[]; mapped: Partial<Record<ImportField, number>>; custom: CustomFieldDef[] } {
  const issues: ImportIssue[] = [];
  if (grid.length < 2) return { rows: [], issues: [{ line: 1, message: "الملف فارغ أو بلا صفوف بعد العناوين" }], mapped: {}, custom: [] };
  const mapped = mapHeaders(grid[0]!);
  if (mapped.name === undefined) {
    return { rows: [], issues: [{ line: 1, message: "لم أجد عمود «الاسم» في الصف الأول" }], mapped, custom: [] };
  }
  const taken = new Set(Object.values(mapped));
  const columns = customColumns(customization).flatMap(({ field, header }) => {
    const at = grid[0]!.findIndex((h, i) => !taken.has(i) && normHeader(h) === normHeader(header));
    return at < 0 ? [] : [{ field, at }];
  });
  const rawCustom: { template: Record<string, unknown>; variant: Record<string, unknown> }[] = [];
  const body = grid.slice(1);
  if (body.length > MAX_IMPORT_ROWS) issues.push({ line: 0, message: `الحد الأقصى ${MAX_IMPORT_ROWS} سطر في الملف الواحد؛ قسّم الملف` });
  const rows: ImportRow[] = [];
  const skus = new Map<string, number>();
  const barcodes = new Map<string, number>();
  body.slice(0, MAX_IMPORT_ROWS).forEach((r, i) => {
    const line = i + 2;
    const name = text(r, mapped.name);
    if (!name) {
      if (r.some((c) => c.trim())) issues.push({ line, message: "الاسم فارغ" });
      return;
    }
    const barcode = text(r, mapped.barcode).replace(/\s+/g, "") || null;
    let sku = text(r, mapped.sku).replace(/\s+/g, "-");
    if (!sku) sku = barcode ?? `IMP-${String(line).padStart(4, "0")}`;
    if (!SKU_RE.test(sku)) issues.push({ line, message: `الرمز «${sku}» غير صالح: أحرف إنجليزية وأرقام و(. _ - /) فقط` });
    if (barcode && !/^[0-9A-Za-z-]{4,32}$/.test(barcode)) issues.push({ line, message: `الباركود «${barcode}» غير صالح` });
    const key = sku.toLowerCase();
    if (skus.has(key)) issues.push({ line, message: `الرمز «${sku}» مكرر (السطر ${skus.get(key)})` });
    else skus.set(key, line);
    if (barcode) {
      if (barcodes.has(barcode)) issues.push({ line, message: `الباركود مكرر (السطر ${barcodes.get(barcode)})` });
      else barcodes.set(barcode, line);
    }
    const num = (f: ImportField, label: string, min = 0): number | null => {
      const raw = text(r, mapped[f]);
      if (!raw) return null;
      const n = parseNumber(raw);
      if (n === null || n < min) {
        issues.push({ line, message: `${label} «${raw}» ليس رقماً صالحاً` });
        return null;
      }
      return n;
    };
    const own: (typeof rawCustom)[number] = { template: {}, variant: {} };
    for (const { field, at } of columns) {
      const raw = text(r, at);
      if (raw) own[field.form as "template" | "variant"][field.key] = cellValue(field, raw);
    }
    rawCustom.push(own);
    rows.push({
      line,
      name: name.slice(0, 200),
      variant: text(r, mapped.variant) || null,
      sku,
      barcode,
      category: text(r, mapped.category) || null,
      brand: text(r, mapped.brand) || null,
      unit: text(r, mapped.unit) || null,
      price: num("price", "السعر"),
      cost: num("cost", "التكلفة"),
      qty: num("qty", "الكمية") ?? 0,
      reorder: num("reorder", "حد الطلب"),
      color: text(r, mapped.color) || null,
      size: text(r, mapped.size) || null,
      material: text(r, mapped.material) || null,
      custom: { template: {}, variant: {} },
    });
  });

  // خانات الصنف مشتركة بين أسطر المنتج الواحد: أول قيمة مكتوبة تفوز، والناقص يُذكر مرة على أول سطر
  const products = new Map<string, number[]>();
  rows.forEach((r, i) => products.set(productKey(r), [...(products.get(productKey(r)) ?? []), i]));
  const check = (form: "template" | "variant", i: number, raw: Record<string, unknown>) => {
    const r = rows[i]!;
    const attrs = { "attr:color": r.color, "attr:size": r.size, "attr:capacity": r.size, "attr:material": r.material };
    const result = validateCustomValues(form, customization, raw, { record: form === "template" ? { "core:category": r.category, "core:brand": r.brand, ...attrs } : attrs });
    if (!result.ok) {
      for (const x of result.issues) issues.push({ line: r.line, message: x.message.replaceAll('"', "") });
      return {};
    }
    return Object.fromEntries(Object.entries(result.value).filter((e): e is [string, CustomValue] => e[1] !== null));
  };
  for (const at of products.values()) {
    const merged = Object.assign({}, ...at.map((i) => rawCustom[i]!.template).reverse()) as Record<string, unknown>;
    const template = check("template", at[0]!, merged);
    for (const i of at) rows[i]!.custom = { template, variant: check("variant", i, rawCustom[i]!.variant) };
  }
  issues.sort((a, b) => a.line - b.line);
  return { rows, issues, mapped, custom: columns.map((c) => c.field) };
}

/** أسطر المنتج الواحد: الاسم والتصنيف نفساهما. */
export const productKey = (r: Pick<ImportRow, "name" | "category">): string => `${r.name.trim()}\u0000${normalizeCategory(r.category) ?? ""}`;

/** أسماء الوحدات العربية الشائعة → رمز الوحدة في القطاع. */
export function unitIdFromLabel(label: string | null, available: readonly { id: string; label: string }[], fallback: string): string | null {
  if (!label) return fallback;
  const n = normHeader(label);
  const hit = available.find((u) => normHeader(u.label) === n || u.id === n || (n.startsWith(normHeader(u.label)) && n.length - normHeader(u.label).length <= 1));
  return hit?.id ?? null;
}

/** ملف قالب CSV جاهز للتنزيل (بعناوين عربية ومثالين). */
export function importTemplateCsv(withColor: boolean, extra: readonly string[] = []): string {
  const head = ["الاسم", "النسخة", "الرمز", "الباركود", "التصنيف", "العلامة", "الوحدة", "سعر البيع", "التكلفة", "الكمية", "حد الطلب", ...(withColor ? ["اللون", "المادة"] : ["المقاس"]), ...extra];
  const rows = withColor
    ? [
        ["طنجرة جرانيت", "24 سم أسود", "POT-24-BLK", "", "المطبخ / أواني الطبخ", "دار الطهي", "قطعة", "149", "92", "12", "4", "أسود", "ألمنيوم"],
        ["طنجرة جرانيت", "28 سم أسود", "POT-28-BLK", "", "المطبخ / أواني الطبخ", "دار الطهي", "قطعة", "179", "110", "6", "3", "أسود", "ألمنيوم"],
      ]
    : [
        ["كرتون شحن", "60×40×40", "BOX-6040", "", "مواد التغليف", "", "كرتونة", "4.5", "2.8", "400", "150", "60×40×40"],
        ["شريط تغليف 48مم", "", "TAPE-48", "", "مواد التغليف", "", "علبة", "38", "24", "60", "50", ""],
      ];
  const esc = (c: string) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c);
  return "\uFEFF" + [head, ...rows.map((r) => [...r, ...extra.map(() => "")])].map((r) => r.map(esc).join(",")).join("\r\n") + "\r\n";
}
