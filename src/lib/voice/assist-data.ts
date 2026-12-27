// فهرس أصناف المتجر في المتصفح: يُحمَّل مرة ويُحدَّث في الخلفية، فتظهر النتائج أثناء الكلام بلا انتظار الخادم،
// ويبقى البحث يعمل حين ينقطع الاتصال. لكل متجر نسخته، وتُمسح بإغلاق التبويب (sessionStorage).
import { EDITION } from "@/core/edition";
import type { AssistantItem } from "@/core/services/assistant";

export interface AssistItems {
  items: AssistantItem[];
  usdRate: number | null;
  currency: string;
}

const FRESH_MS = 60_000;
const MAX_CHARS = 2_000_000;
const memory = new Map<string, { at: number; data: AssistItems }>();
const key = (storeId: string) => `kairos:items:${storeId}`;

function stored(storeId: string): AssistItems | null {
  try {
    const raw = sessionStorage.getItem(key(storeId));
    return raw ? (JSON.parse(raw) as AssistItems) : null;
  } catch {
    return null;
  }
}

/** يعطي المحفوظ فوراً ثم الأحدث من الخادم. يرمي فقط إن لم يكن لدينا شيء إطلاقاً. */
export async function loadAssistItems(storeId: string, onData: (data: AssistItems) => void): Promise<void> {
  const have = memory.get(storeId);
  const local = have?.data ?? stored(storeId);
  if (local) onData(local);
  if (have && Date.now() - have.at < FRESH_MS) return;
  try {
    const res = await fetch("/api/assist", { cache: "no-store", headers: { "x-kairos-section": EDITION.id } });
    const body = (await res.json()) as { ok: boolean } & AssistItems;
    if (!body.ok) throw new Error("assist unavailable");
    const data = { items: body.items, usdRate: body.usdRate, currency: body.currency };
    memory.set(storeId, { at: Date.now(), data });
    onData(data);
    const text = JSON.stringify(data);
    if (text.length < MAX_CHARS) sessionStorage.setItem(key(storeId), text);
  } catch (error) {
    if (!local) throw error;
  }
}
