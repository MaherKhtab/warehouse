// حذف متجر نهائياً (لمالك المنصة وحده، باتصال مالك الجداول). معاملة واحدة: يُحذف كله أو لا يتغير شيء.
// الدفاتر للإلحاق فقط ومحمية بمشغّلات، فتُعطَّل مشغّلات الجداول داخل المعاملة نفسها ثم تعود قبل إتمامها؛
// قيود المفاتيح الأجنبية تبقى فاعلة، وكل حذف مقيّد بمعرّف المتجر. حسابات المستخدمين نفسها لا تُحذف.
import { DomainError } from "../db/errors";
import { assertUuid } from "../db/tenant-context";
import type { Database, SqlClient } from "../db/types";

export interface DeletePreview {
  name: string;
  products: number;
  movements: number;
  invoices: number;
  members: number;
}

export async function adminDeletePreview(adminDb: Database, tenantId: string): Promise<DeletePreview | null> {
  assertUuid(tenantId, "tenantId");
  return adminDb.transaction(async (tx) => {
    // جداول المتجر تحت FORCE RLS حتى على مالكها: سياق المتجر يفتح صفوفه وحدها
    await tx.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantId]);
    const { rows } = await tx.query<{ name: string; products: number; movements: number; invoices: number; members: number }>(
      `SELECT t.name,
              (SELECT count(*)::int FROM product_variants v WHERE v.tenant_id = t.id) AS products,
              (SELECT count(*)::int FROM stock_movements m WHERE m.tenant_id = t.id) AS movements,
              (SELECT count(*)::int FROM acc_invoices i WHERE i.tenant_id = t.id) AS invoices,
              (SELECT count(*)::int FROM memberships s WHERE s.tenant_id = t.id) AS members
         FROM tenants t WHERE t.id = $1`,
      [tenantId],
    );
    const r = rows[0];
    return r ? { name: r.name, products: Number(r.products), movements: Number(r.movements), invoices: Number(r.invoices), members: Number(r.members) } : null;
  });
}

const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;

/** جداول المتاجر، الابن قبل الأب، حتى لا يعترض مفتاح أجنبي على الحذف. */
async function tenantTables(tx: SqlClient): Promise<{ name: string; forced: boolean }[]> {
  const { rows: tables } = await tx.query<{ name: string; forced: boolean }>(
    `SELECT c.relname AS name, c.relforcerowsecurity AS forced
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
       JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped
      WHERE c.relkind = 'r' ORDER BY c.relname`,
  );
  const { rows: links } = await tx.query<{ child: string; parent: string }>(
    `SELECT DISTINCT c.relname AS child, p.relname AS parent
       FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_class p ON p.oid = k.confrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
      WHERE k.contype = 'f' AND k.conrelid <> k.confrelid`,
  );
  const left = new Map(tables.map((t) => [t.name, t]));
  const order: { name: string; forced: boolean }[] = [];
  while (left.size > 0) {
    const ready = [...left.values()].filter((t) => !links.some((l) => l.parent === t.name && left.has(l.child)));
    if (ready.length === 0) throw new Error(`foreign key cycle between: ${[...left.keys()].join(", ")}`);
    for (const t of ready) {
      order.push(t);
      left.delete(t.name);
    }
  }
  return order;
}

/** يحذف المتجر وكل بياناته بعد مطابقة اسمه المكتوب. لا تراجع بعدها. */
export async function adminDeleteTenant(adminDb: Database, tenantId: string, typedName: string): Promise<{ name: string }> {
  assertUuid(tenantId, "tenantId");
  return adminDb.transaction(async (tx) => {
    // لا ينتظر طويلاً خلف عمل متجر آخر: يفشل نظيفاً ويُعاد
    await tx.query("SELECT set_config('lock_timeout', '8s', true), set_config('app.current_tenant_id', $1, true)", [tenantId]);
    const { rows } = await tx.query<{ name: string }>("SELECT name FROM tenants WHERE id = $1 FOR UPDATE", [tenantId]);
    const store = rows[0];
    if (!store) throw new DomainError("NOT_FOUND", "المتجر غير موجود أو حُذف سابقاً");
    if (typedName.trim() !== store.name.trim()) throw new DomainError("VALIDATION", `الاسم المكتوب لا يطابق اسم المتجر «${store.name}». لم يُحذف شيء`);

    const tables = [...(await tenantTables(tx)), { name: "tenants", forced: true }];
    for (const t of tables) {
      await tx.query(`ALTER TABLE public.${quote(t.name)} DISABLE TRIGGER USER`);
      if (t.forced) await tx.query(`ALTER TABLE public.${quote(t.name)} NO FORCE ROW LEVEL SECURITY`);
    }
    for (const t of tables) await tx.query(`DELETE FROM public.${quote(t.name)} WHERE ${t.name === "tenants" ? "id" : "tenant_id"} = $1`, [tenantId]);
    for (const t of tables) {
      if (t.forced) await tx.query(`ALTER TABLE public.${quote(t.name)} FORCE ROW LEVEL SECURITY`);
      await tx.query(`ALTER TABLE public.${quote(t.name)} ENABLE TRIGGER USER`);
    }
    return { name: store.name };
  });
}
