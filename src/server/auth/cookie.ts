// بادئة كوكي الجلسة خاصة بكل إصدار: المتصفح لا يفصل الكوكيز حسب المنفذ،
// فموقعان على localhost (المستودع ومنزلي) بنفس البادئة يكتب كل منهما فوق جلسة الآخر.
// وحدة صغيرة بلا اعتمادات ثقيلة حتى يستوردها proxy.ts دون سحب مكتبات قاعدة البيانات.
import { EDITION } from "@/core/edition";

export const AUTH_COOKIE_PREFIX = EDITION.cookiePrefix;
