// سياق المستأجر والمستخدم داخل المعاملات.
// set_config(..., true) محلي للمعاملة: ينتهي مع COMMIT/ROLLBACK ولا يتسرب لاتصال آخر في الـ pool.
import { WAREHOUSE_TZ } from "../time";
import { DomainError, translateDbError } from "./errors";
import type { Database, SqlClient } from "./types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const USER_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

export function assertUuid(value: string, label = "id"): void {
  if (!UUID_RE.test(value)) throw new DomainError("VALIDATION", `${label} غير صالح`);
}

export function assertUserId(value: string): void {
  if (!USER_ID_RE.test(value)) throw new DomainError("VALIDATION", "userId غير صالح");
}

async function run<T>(db: Database, fn: (tx: SqlClient) => Promise<T>): Promise<T> {
  try {
    return await db.transaction(fn);
  } catch (error) {
    throw translateDbError(error);
  }
}

/** معاملة مضبوطة على متجر واحد. على قاعدة مربوطة بعضوية، المتجر يجب أن يطابقها. */
export async function withTenant<T>(db: Database, tenantId: string, fn: (tx: SqlClient) => Promise<T>): Promise<T> {
  assertUuid(tenantId, "tenantId");
  if (db.boundTenantId !== undefined && db.boundTenantId !== tenantId) {
    throw new DomainError("TENANT_MISMATCH", "المتجر المطلوب لا يطابق المتجر الموثّق في الجلسة");
  }
  return run(db, async (tx) => {
    // التوقيت مع السياق: «اليوم» في قاعدة البيانات (تاريخ الفاتورة، مبيعات اليوم) يوم المحل لا يوم خادم في غرينتش،
    // وإلا سُجّل بيع ما بعد منتصف الليل على اليوم السابق.
    await tx.query("SELECT set_config('app.current_tenant_id', $1, true), set_config('TimeZone', $2, true)", [tenantId, WAREHOUSE_TZ]);
    return fn(tx);
  });
}

/** معاملة بهوية مستخدم فقط (بلا متجر): قائمة متاجره وإنشاء متجر يملكه. */
export async function withUser<T>(db: Database, userId: string, fn: (tx: SqlClient) => Promise<T>): Promise<T> {
  assertUserId(userId);
  return run(db, async (tx) => {
    await tx.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    return fn(tx);
  });
}

/** معاملة بلا سياق — لعمليات النظام والاختبارات فقط. */
export async function withoutTenant<T>(db: Database, fn: (tx: SqlClient) => Promise<T>): Promise<T> {
  return run(db, fn);
}

/**
 * يشغّل مجموعة استدعاءات خدمات كمعاملة واحدة ذرية: كل withTenant داخلها يعيد استخدام نفس المعاملة
 * (ونفس سياق RLS والعضوية الموثّقة)، وأي فشل يُلغي كل شيء.
 */
export async function inSingleTransaction<T>(db: Database, fn: (scoped: Database) => Promise<T>): Promise<T> {
  return run(db, (tx) =>
    fn({
      boundTenantId: db.boundTenantId,
      transaction: <R>(inner: (t: SqlClient) => Promise<R>) => inner(tx),
    }),
  );
}

/**
 * قاعدة مربوطة بعضوية: كل معاملة تبدأ بـ app.enter_tenant الذي يتحقق داخل قاعدة البيانات
 * من أن المستخدم عضو في المتجر ثم يضبط app.current_user_id وapp.current_tenant_id.
 * إن أُلغيت العضوية أثناء الجلسة تفشل المعاملة التالية فوراً.
 */
export function memberDatabase(base: Database, userId: string, tenantId: string): Database {
  assertUserId(userId);
  assertUuid(tenantId, "tenantId");
  return {
    boundTenantId: tenantId,
    transaction<T>(fn: (tx: SqlClient) => Promise<T>): Promise<T> {
      return base.transaction(async (tx) => {
        await tx.query("SELECT app.enter_tenant($1::uuid, $2)", [tenantId, userId]);
        return fn(tx);
      });
    },
  };
}

/**
 * قاعدة مالك المنصة لمشاهدة متجر زبون: كل معاملة READ ONLY، فترفض PostgreSQL نفسها أي كتابة
 * (ولو من دالة SECURITY DEFINER)، ومربوطة بهذا المتجر وحده تحت RLS. يتحقق المستدعي أن المستخدم مالك المنصة.
 */
export function viewerDatabase(base: Database, tenantId: string): Database {
  assertUuid(tenantId, "tenantId");
  return {
    boundTenantId: tenantId,
    transaction<T>(fn: (tx: SqlClient) => Promise<T>): Promise<T> {
      return base.transaction(async (tx) => {
        await tx.query("SET TRANSACTION READ ONLY");
        await tx.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantId]);
        // هوية صاحب المتجر: بعض القراءات (قائمة الفريق) محصورة بأعضائه
        await tx.query(
          "SELECT set_config('app.current_user_id', coalesce((SELECT user_id FROM memberships WHERE tenant_id = $1::uuid AND role = 'owner' ORDER BY created_at LIMIT 1), ''), true)",
          [tenantId],
        );
        return fn(tx);
      });
    },
  };
}
