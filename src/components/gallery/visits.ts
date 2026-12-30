// جانب الزائر من العدّاد: زيارة واحدة لكل جهاز في اليوم لكل مهنة، بلا كوكي ولا هوية. النظام قد يكون نائماً، فتبقى
// الزيارة في قائمة على جهازه حتى يجيب الخادم، ولو في زيارة تالية. أجهزة المالك لا تُحسب.
import { useEffect } from "react";
import { visitLine, type VisitKind } from "@/core/gallery-visit";

const KEY = "kairos-visits";
const OWNER = "kairos-owner";
const RETRY_MS = 6_000;
/** نحو دقيقتين ونصف: يستيقظ النظام في أقل منها. */
const TRIES = 25;

interface Saved { seen: Record<string, string>; queue: string[] }
let memory: Saved = { seen: {}, queue: [] }; // متصفح يمنع التخزين
function read(): Saved {
  try {
    return { seen: {}, queue: [], ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Saved>) };
  } catch {
    return memory;
  }
}
function save(s: Saved): void {
  memory = s;
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {}
}

/** هذا جهاز مالك المنصة: زياراته لا تُحسب. */
export function markOwnerDevice(): void {
  try {
    localStorage.setItem(OWNER, "1");
  } catch {}
}
function ignored(): boolean {
  try {
    return navigator.webdriver || localStorage.getItem(OWNER) === "1";
  } catch {
    return navigator.webdriver;
  }
}

export function countVisit(api: string, trade: string, kind: VisitKind): void {
  if (ignored()) return;
  const line = visitLine({ trade, kind });
  const today = new Date().toDateString();
  const s = read();
  if (s.seen[line] === today) return;
  // أيام سابقة لا تلزم: تبقى علامات اليوم وحدها
  save({ seen: { ...Object.fromEntries(Object.entries(s.seen).filter(([, d]) => d === today)), [line]: today }, queue: [...s.queue, line].slice(-20) });
  void send(api);
}

let sending = false;
async function send(api: string): Promise<void> {
  if (sending) return;
  sending = true;
  let tries = TRIES;
  try {
    for (let line = read().queue[0]; line !== undefined; line = read().queue[0]) {
      // keepalive: يكمل ولو أغلق الزائر الصفحة أو انتقل إلى واتساب. أي رد مقروء = وصل
      const answered = await fetch(api, { method: "POST", body: line, keepalive: true, credentials: "omit", headers: { "content-type": "text/plain" } }).then(() => true, () => false);
      if (answered) {
        const s = read();
        save({ ...s, queue: s.queue.slice(1) });
      } else if (tries-- > 0) await new Promise((r) => setTimeout(r, RETRY_MS));
      else return;
    }
  } finally {
    sending = false;
  }
}

/** زيارة صفحة مهنة (أو صفحة كل المهن)، ومعها ما لم يصل من قبل. */
export function useVisit(api: string, trade: string): void {
  useEffect(() => {
    // «صفحة العرض» من غرفة التحكم تحمل ?me: جهاز المالك. تُزال من الرابط حتى لا تُنسخ لزبون
    if (new URLSearchParams(location.search).has("me")) {
      markOwnerDevice();
      history.replaceState(history.state, "", location.pathname);
    }
    countVisit(api, trade, "view");
    if (!ignored()) void send(api);
  }, [api, trade]);
}
