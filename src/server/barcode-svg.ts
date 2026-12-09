// رسم الرموز على الخادم فقط (bwip-js لا يدخل حزمة المتصفح).
// النص المقروء يُرسم خارج SVG بخط الواجهة، فلا يحتوي SVG إلا على مسارات — آمن للإدراج.
import { toSVG } from "bwip-js";
import type { LabelCode } from "@/core/barcode/labels";

const LINEAR_HEIGHT_MM = 12;

export function renderBarcodeSvg(code: LabelCode): string | null {
  if (!code.ok) return null;
  try {
    return toSVG({
      bcid: code.symbology,
      text: code.data,
      scale: 2,
      includetext: false,
      ...(code.symbology === "qrcode" ? { eclevel: "M" } : { height: LINEAR_HEIGHT_MM }),
    });
  } catch {
    return null; // بيانات لا تقبلها الرمزية — تُعرض رسالة بدل الرمز
  }
}
