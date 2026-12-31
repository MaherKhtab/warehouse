import { ALHADI } from "@/core/edition";

/** تلميح الخانة بلا «أو قله» في مركز الهادي: تطبيقه على هاتف لا يتعرف على الكلام. */
export const typedHint = <T extends string | undefined>(hint: T): T => (ALHADI && hint ? (hint.replace(/،? أو قله| أو قل(?= )/, "") as T) : hint);
