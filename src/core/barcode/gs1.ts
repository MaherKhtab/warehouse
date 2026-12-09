// بيانات GS1-128: البناء للطباعة والتحليل عند المسح.
// المعرّفات المدعومة: (01) GTIN-14، (17) تاريخ الصلاحية YYMMDD، (10) التشغيلة، (21) الرقم التسلسلي.
import { isValidGtin, toGtin14 } from "./gtin";

/** فاصل المجموعات (FNC1 بعد حقل متغير الطول) كما ترسله الماسحات. */
export const GS = "\u001d";

export interface Gs1Data {
  gtin?: string;
  lotCode?: string;
  /** YYYY-MM-DD */
  expiresOn?: string;
  serialNumber?: string;
}

const LOT_RE = /^[\x21-\x7E]{1,20}$/;

function toYymmdd(date: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  return m ? `${m[1]!.slice(2)}${m[2]}${m[3]}` : null;
}

function fromYymmdd(v: string): string | null {
  if (!/^\d{6}$/.test(v)) return null;
  const yy = Number(v.slice(0, 2));
  const mm = v.slice(2, 4);
  let dd = v.slice(4, 6);
  if (Number(mm) < 1 || Number(mm) > 12) return null;
  // معيار GS1: يوم 00 = آخر يوم في الشهر
  const year = 2000 + yy;
  if (dd === "00") dd = String(new Date(Date.UTC(year, Number(mm), 0)).getUTCDate()).padStart(2, "0");
  return `${year}-${mm}-${dd}`;
}

/**
 * يبني نص GS1-128 بصيغة الأقواس (يفهمها bwip-js ويقرأها الإنسان).
 * الحقول ثابتة الطول أولاً، والمتغيرة (10، 21) في النهاية.
 */
export function buildGs1(data: Gs1Data): { text: string } | { error: string } {
  if (!data.gtin) return { error: "GS1-128 يتطلب باركود GTIN صالحاً للصنف" };
  const gtin14 = toGtin14(data.gtin);
  if (!gtin14) return { error: "باركود الصنف ليس GTIN صالحاً" };
  let text = `(01)${gtin14}`;
  if (data.expiresOn) {
    const yymmdd = toYymmdd(data.expiresOn);
    if (!yymmdd) return { error: "تاريخ الصلاحية غير صالح" };
    text += `(17)${yymmdd}`;
  }
  if (data.lotCode) {
    if (!LOT_RE.test(data.lotCode)) return { error: "رمز التشغيلة: حتى 20 حرفاً لاتينياً أو رقماً" };
    text += `(10)${data.lotCode}`;
  }
  if (data.serialNumber) {
    if (!LOT_RE.test(data.serialNumber)) return { error: "الرقم التسلسلي: حتى 20 حرفاً لاتينياً أو رقماً" };
    text += `(21)${data.serialNumber}`;
  }
  return { text };
}

const FIXED: Readonly<Record<string, number>> = { "01": 14, "17": 6, "11": 6, "15": 6 };
const VARIABLE = new Set(["10", "21"]);

/**
 * يحلل رمزاً ممسوحاً بصيغة GS1: الأقواس "(01)...(10)..." أو الخام "01...10...<GS>17...".
 * يعيد null إن لم يكن GS1 صالحاً (حتى لا يُخلط برمز داخلي).
 */
export function parseGs1(raw: string): Gs1Data | null {
  let s = raw.trim().replace(/^\]C1/, "");
  const out: Gs1Data = {};

  if (s.startsWith("(")) {
    const re = /\((\d{2})\)([^()]*)/g;
    let m: RegExpExecArray | null;
    let consumed = 0;
    while ((m = re.exec(s))) {
      consumed += m[0].length;
      if (!apply(out, m[1]!, m[2]!)) return null;
    }
    return consumed === s.length && out.gtin ? out : null;
  }

  if (!/^01\d{14}/.test(s)) return null;
  while (s.length > 0) {
    const ai = s.slice(0, 2);
    s = s.slice(2);
    let value: string;
    if (FIXED[ai] !== undefined) {
      value = s.slice(0, FIXED[ai]);
      if (value.length !== FIXED[ai]) return null;
      s = s.slice(FIXED[ai]);
    } else if (VARIABLE.has(ai)) {
      const end = s.indexOf(GS);
      value = end === -1 ? s : s.slice(0, end);
      s = end === -1 ? "" : s.slice(end + 1);
    } else {
      return null;
    }
    if (s.startsWith(GS)) s = s.slice(1);
    if (!apply(out, ai, value)) return null;
  }
  return out.gtin ? out : null;
}

function apply(out: Gs1Data, ai: string, value: string): boolean {
  switch (ai) {
    case "01":
      if (!isValidGtin(value)) return false;
      out.gtin = value;
      return true;
    case "17": {
      const d = fromYymmdd(value);
      if (!d) return false;
      out.expiresOn = d;
      return true;
    }
    case "10":
      out.lotCode = value;
      return value.length > 0 && value.length <= 20;
    case "21":
      out.serialNumber = value;
      return value.length > 0 && value.length <= 20;
    case "11":
    case "15":
      return /^\d{6}$/.test(value); // مقبولة ومتجاهلة (تاريخ إنتاج/أفضل قبل)
    default:
      return false;
  }
}
