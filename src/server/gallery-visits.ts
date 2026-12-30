// الزيارات تُجمع في الذاكرة وتُكتب دفعة واحدة. قاعدة Neon المجانية محسوبة بساعات يقظتها: زيارات إعلان متفرقة لو كُتبت
// واحدة واحدة لأبقتها مستيقظة حتى تنفد ساعات الشهر، فتتوقف عن الزبائن أنفسهم.
import { DESKTOP } from "@/core/edition";
import { parseVisit, type Visit } from "@/core/gallery-visit";
import { addVisits, type VisitCount } from "@/core/services/gallery-visits";
import { zonedDay } from "@/core/time";
import { getRuntime } from "./db";
import { GALLERY_URL, SITE_URL } from "./site-url";

/** بعد آخر زيارة بهذه المدة تُكتب: قبل أن ينام الخادم (ربع ساعة بلا زيارات). */
const QUIET_MS = 10 * 60_000;
/** زيارات متواصلة: تُكتب على الأكثر كل هذه المدة، أو حين يبلغ المجموع هذا العدد. */
const HOLD_MS = 45 * 60_000;
const FULL = 25;

export class VisitBuffer {
  #counts = new Map<string, VisitCount>();
  #since = 0;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #writing: Promise<void> = Promise.resolve();
  constructor(private readonly write: (rows: VisitCount[]) => Promise<void>) {}

  add(v: Visit, now = Date.now()): void {
    this.#merge([{ ...v, day: zonedDay(new Date(now)), n: 1 }], now);
    const total = [...this.#counts.values()].reduce((s, r) => s + r.n, 0);
    if (total >= FULL || now - this.#since >= HOLD_MS) void this.flush();
    else this.#later();
  }

  /** يكتب ما تجمّع. فشل الكتابة يعيد الأرقام إلى الذاكرة لمحاولة لاحقة. */
  flush(): Promise<void> {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    const rows = [...this.#counts.values()];
    this.#counts = new Map();
    if (rows.length)
      this.#writing = this.#writing.then(() => this.write(rows)).catch((error: unknown) => {
        console.error("gallery visits", error);
        this.#merge(rows, Date.now());
        this.#later();
      });
    return this.#writing;
  }

  #merge(rows: readonly VisitCount[], now: number): void {
    if (this.#counts.size === 0) this.#since = now;
    for (const r of rows) {
      const key = `${r.day} ${r.trade} ${r.kind}`;
      this.#counts.set(key, { ...r, n: (this.#counts.get(key)?.n ?? 0) + r.n });
    }
  }

  #later(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.flush(), QUIET_MS);
    this.#timer.unref?.();
  }
}

const shared = globalThis as typeof globalThis & { __galleryVisits?: VisitBuffer };
export const visits = (): VisitBuffer =>
  (shared.__galleryVisits ??= new VisitBuffer(async (rows) => {
    const { admin } = await getRuntime();
    if (admin) await addVisits(admin, rows);
  }));

// حد لكل عنوان: لا يضخّم أحد أرقام مهنة بصفحة تعيد نفسها. الذاكرة تكفي: عملية واحدة تخدم المسار.
const WINDOW_MS = 15 * 60_000;
const PER_ADDRESS = 60;
const seen = new Map<string, { count: number; until: number }>();
function tooMany(address: string, now: number): boolean {
  for (const [k, s] of seen) if (s.until <= now) seen.delete(k);
  if (seen.size > 5_000) return true;
  const s = seen.get(address) ?? { count: 0, until: now + WINDOW_MS };
  s.count += 1;
  seen.set(address, s);
  return s.count > PER_ADDRESS;
}

const GATEWAY = new URL(GALLERY_URL).origin;
/** يستقبل زيارة من صفحات القوالب (في الموقع، أو في نسختها التي لا تنام). كل رد مقروء للصفحة: فتعرف أنه وصل ولا تعيده. */
export async function acceptVisit(request: Request, buffer: VisitBuffer, now = Date.now()): Promise<Response> {
  const headers = { "access-control-allow-origin": GATEWAY, "cache-control": "no-store", vary: "origin" };
  const reply = (status: number) => new Response(null, { status, headers });
  if (DESKTOP) return new Response(null, { status: 404 });
  const origin = request.headers.get("origin");
  const ours = request.headers.get("sec-fetch-site") === "same-origin" || (origin !== null && (origin === GATEWAY || (SITE_URL !== undefined && origin === new URL(SITE_URL).origin)));
  if (!ours) return reply(403);
  const visit = parseVisit((await request.text()).slice(0, 80));
  if (!visit) return reply(400);
  if (tooMany(request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "", now)) return reply(429);
  buffer.add(visit, now);
  return reply(204);
}
