// مواقع غرفة التحكم: الموقع الجاري دائماً، ومعه أي موقع آخر من مواقع كايروس أُضيف رابط قاعدته في البيئة.
//   ADMIN_DB_WAREHOUSE / ADMIN_DB_HOMEWARE / ADMIN_DB_ACCOUNTING = رابط مالك جداول ذلك الموقع
// بلا أي متغير تعمل الغرفة على زبائن هذا الموقع وحده كما كانت. للخادم فقط، ولمالك المنصة فقط (تتحقق كل صفحة وإجراء).
import { COMBINED, EDITION } from "@/core/edition";
import { EDITIONS, type EditionId } from "@/core/editions";
import { createPgDatabase } from "@/core/db/pg-adapter";
import type { Database } from "@/core/db/types";
import type { ConsoleSite } from "@/core/services/console";
import { getRuntime } from "./db";

const ENV_NAMES: Readonly<Record<EditionId, string>> = {
  warehouse: "ADMIN_DB_WAREHOUSE",
  homeware: "ADMIN_DB_HOMEWARE",
  accounting: "ADMIN_DB_ACCOUNTING",
};

// singleton على globalThis: لا يُفتح اتصال جديد بكل طلب ولا مع إعادة التحميل (HMR)
const store = globalThis as typeof globalThis & { __consoleSites?: Map<string, Database> };

async function remote(url: string): Promise<Database> {
  const pools = (store.__consoleSites ??= new Map());
  const have = pools.get(url);
  if (have) return have;
  const { Pool } = await import("pg");
  // اتصالان يكفيان لشخص واحد؛ ومهلة قصيرة حتى لا يعلّق موقع متوقف صفحة الغرفة كلها
  const pool = new Pool({ connectionString: url, max: 2, idleTimeoutMillis: 20_000, connectionTimeoutMillis: 12_000 });
  pool.on("error", () => undefined); // قطع اتصال خامل من طرف القاعدة ليس خطأً في الطلب
  const db = createPgDatabase(pool);
  pools.set(url, db);
  return db;
}

/** المواقع الموصولة: الجاري أولاً ثم البقية بترتيب ثابت. فارغة إن لم يكن اتصال الإدارة مهيأً. */
export async function getConsoleSites(): Promise<ConsoleSite[]> {
  const { admin } = await getRuntime();
  // الخدمة المشتركة: الأقسام الثلاثة في هذه القاعدة نفسها، فكلها موصولة بلا إعداد
  if (admin && COMBINED) {
    const ids = [EDITION.id, ...(Object.keys(EDITIONS) as EditionId[]).filter((id) => id !== EDITION.id)];
    return ids.map((id) => ({ id, edition: EDITIONS[id], admin, shared: true }));
  }
  const sites: ConsoleSite[] = admin ? [{ id: EDITION.id, edition: EDITION, admin }] : [];
  for (const id of Object.keys(ENV_NAMES) as EditionId[]) {
    const url = process.env[ENV_NAMES[id]]?.trim();
    if (id === EDITION.id || !url) continue;
    sites.push({ id, edition: EDITIONS[id], admin: await remote(url) });
  }
  return sites;
}
