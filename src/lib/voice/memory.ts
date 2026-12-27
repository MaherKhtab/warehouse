// يتعلم من صاحبه: ما اختاره المستخدم بعد جملة يُقدَّم أولاً حين يقولها ثانية («الكبايات» عنده = طقم كاسات الشاي).
// على الجهاز وحده ولكل متجر، بحد 200 جملة. لا يُرسل شيء.
import { rawWords, rootOf } from "../search/text";

const MAX = 200;
const key = (storeId: string) => `kairos:heard:${storeId}`;
/** الجملة بجذور كلماتها، فتُعرف «الكبايات» و«كباية». */
const phrase = (text: string) => rawWords(text).map(rootOf).sort().join(" ");

function read(storeId: string): [string, string][] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(key(storeId)) ?? "[]");
    return Array.isArray(v) ? (v as [string, string][]).filter((e) => Array.isArray(e) && e.length === 2) : [];
  } catch {
    return [];
  }
}

export function recall(storeId: string, text: string): string | null {
  if (typeof window === "undefined" || !text) return null;
  const p = phrase(text);
  return read(storeId).find(([k]) => k === p)?.[1] ?? null;
}

export function remember(storeId: string, text: string, itemId: string): void {
  const p = phrase(text);
  if (!p) return;
  try {
    localStorage.setItem(key(storeId), JSON.stringify([[p, itemId], ...read(storeId).filter(([k]) => k !== p)].slice(0, MAX)));
  } catch {
    // تصفح خاص أو مساحة ممتلئة: لا يتعطل شيء
  }
}
