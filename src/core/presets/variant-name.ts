// اسم النسخة حين لا يكتبه المستخدم: لونها ومقاسها وسعتها، فتتميّز في الفاتورة والقائمة والبحث الصوتي.
// ما ورد في اسم الصنف نفسه لا يُكرَّر: «طبلية خشبية 120×100» بمقاس «120×100» تبقى كما هي.
// القاعدة نفسها في الترحيل 0070 للنسخ القديمة.
import type { Attributes } from "./types";

const NAMING = ["color", "size", "capacity"] as const;
const UNIT = /\s*(?:مم|سم|مل|لتر|كغ|غ|م|ميكرون)$/;

export function variantNameFrom(attributes: Attributes, templateName = ""): string | null {
  const parts = NAMING.flatMap((k) => {
    const v = attributes[k];
    const text = typeof v === "string" ? v.trim() : "";
    return text && !templateName.includes(text.replace(UNIT, "")) ? [text] : [];
  });
  return parts.length ? parts.join(" ").slice(0, 120) : null;
}
