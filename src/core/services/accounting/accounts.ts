// شجرة الحسابات: القراءة لأي عضو (RLS)، والإنشاء والتعديل للمالك عبر دوال قاعدة البيانات.
// قواعد البنية (الترميز الهرمي، النوع الموروث، الحسابات النظامية) مفروضة بمشغّل acc_accounts_rules.
import { DomainError } from "../../db/errors";
import { assertUuid, withTenant } from "../../db/tenant-context";
import type { Database, SqlClient } from "../../db/types";
import type { AccountType, CashKind, NormalSide, SystemAccountKey } from "../../accounting/types";
import { signedBalance } from "./shared";

export interface Account {
  id: string;
  parentId: string | null;
  code: string;
  name: string;
  type: AccountType;
  normalSide: NormalSide;
  isGroup: boolean;
  systemKey: string | null;
  /** false = حساب رقابي (المخزون، الذمم…) تُرحّله المستندات فقط. */
  allowManual: boolean;
  cashKind: CashKind | null;
  /** عملة الصندوق/البنك الأجنبي (null = العملة الأساسية). */
  currency: string | null;
  isActive: boolean;
  path: string;
  depth: number;
}

export interface AccountWithBalance extends Account {
  /** مجموع المدين والدائن (للحساب التجميعي: كل ما تحته). */
  debit: string;
  credit: string;
  /** الرصيد بإشارة طبيعة الحساب (موجب = رصيد طبيعي). */
  balance: string;
}

interface AccountRow {
  id: string;
  parent_id: string | null;
  code: string;
  name: string;
  account_type: AccountType;
  normal_side: NormalSide;
  is_group: boolean;
  system_key: string | null;
  allow_manual: boolean;
  cash_kind: CashKind | null;
  currency: string | null;
  is_active: boolean;
  path: string;
  depth: number;
}

const ACCOUNT_COLUMNS = `a.id, a.parent_id, a.code, a.name, a.account_type, a.normal_side, a.is_group, a.system_key,
  a.allow_manual, a.cash_kind, a.currency, a.is_active, a.path, a.depth`;

function toAccount(r: AccountRow): Account {
  return {
    id: r.id,
    parentId: r.parent_id,
    code: r.code,
    name: r.name,
    type: r.account_type,
    normalSide: r.normal_side,
    isGroup: r.is_group,
    systemKey: r.system_key,
    allowManual: r.allow_manual,
    cashKind: r.cash_kind,
    currency: r.currency,
    isActive: r.is_active,
    path: r.path,
    depth: Number(r.depth),
  };
}

/** الشجرة كاملة مرتبة بالمسار، مع رصيد كل حساب (والتجميعي = مجموع ما تحته). */
export async function listAccounts(
  db: Database,
  tenantId: string,
  opts: { includeInactive?: boolean } = {},
): Promise<AccountWithBalance[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<AccountRow & { debit: string; credit: string }>(
      `WITH bal AS (
         SELECT account_id, sum(debit_total) AS d, sum(credit_total) AS c FROM acc_account_balances GROUP BY account_id
       )
       SELECT ${ACCOUNT_COLUMNS},
              coalesce(sum(b.d), 0)::text AS debit, coalesce(sum(b.c), 0)::text AS credit
         FROM acc_accounts a
         JOIN acc_accounts s ON s.tenant_id = a.tenant_id AND (s.id = a.id OR s.path LIKE a.path || '/%')
         LEFT JOIN bal b ON b.account_id = s.id
        WHERE $1 OR a.is_active
        GROUP BY a.tenant_id, a.id
        ORDER BY a.path`,
      [opts.includeInactive === true],
    );
    return rows.map((r) => ({
      ...toAccount(r),
      debit: r.debit,
      credit: r.credit,
      balance: signedBalance(r.normal_side, r.debit, r.credit),
    }));
  });
}

export async function readAccount(tx: SqlClient, id: string): Promise<Account | null> {
  const { rows } = await tx.query<AccountRow>(`SELECT ${ACCOUNT_COLUMNS} FROM acc_accounts a WHERE a.id = $1`, [id]);
  return rows[0] ? toAccount(rows[0]) : null;
}

export async function getAccount(db: Database, tenantId: string, id: string): Promise<Account | null> {
  assertUuid(id, "accountId");
  return withTenant(db, tenantId, (tx) => readAccount(tx, id));
}

/** حساب نظامي بمفتاحه (للمحرك والمستندات) داخل معاملة قائمة. */
export async function accountByKey(tx: SqlClient, key: SystemAccountKey): Promise<Account> {
  const { rows } = await tx.query<AccountRow>(`SELECT ${ACCOUNT_COLUMNS} FROM acc_accounts a WHERE a.system_key = $1`, [key]);
  if (!rows[0]) throw new DomainError("NOT_FOUND", `حساب النظام «${key}» غير موجود`);
  return toAccount(rows[0]);
}

export async function getAccountByKey(db: Database, tenantId: string, key: SystemAccountKey): Promise<Account> {
  return withTenant(db, tenantId, (tx) => accountByKey(tx, key));
}

export interface CreateAccountInput {
  parentId: string;
  /** رقمي ويبدأ برمز الأب: تحت 111 → 1112. */
  code: string;
  name: string;
  isGroup?: boolean;
  /** للحسابات النقدية الفرعية: صندوق أو بنك (تظهر في حركة الصندوق). */
  cashKind?: CashKind;
}

export async function createAccount(db: Database, tenantId: string, input: CreateAccountInput): Promise<Account> {
  assertUuid(input.parentId, "parentId");
  const code = input.code.trim();
  const name = input.name.trim();
  if (!/^\d{1,16}$/.test(code)) throw new DomainError("VALIDATION", "رمز الحساب أرقام فقط (حتى 16 خانة)");
  if (name.length === 0 || name.length > 120) throw new DomainError("VALIDATION", "اسم الحساب بين 1 و120 حرفاً");
  if (input.cashKind !== undefined && input.cashKind !== "cash" && input.cashKind !== "bank") {
    throw new DomainError("VALIDATION", "نوع الحساب النقدي: صندوق أو بنك");
  }
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>("SELECT app.acc_create_account($1, $2, $3, $4, $5) AS id", [
      input.parentId,
      code,
      name,
      input.isGroup === true,
      input.cashKind ?? null,
    ]);
    const account = rows[0] ? await readAccount(tx, rows[0].id) : null;
    if (!account) throw new DomainError("NOT_FOUND", "تعذر إنشاء الحساب");
    return account;
  });
}

export interface UpdateAccountInput {
  name?: string;
  isActive?: boolean;
  isGroup?: boolean;
}

export async function updateAccount(db: Database, tenantId: string, id: string, input: UpdateAccountInput): Promise<Account> {
  assertUuid(id, "accountId");
  const name = input.name?.trim();
  if (name !== undefined && (name.length === 0 || name.length > 120)) {
    throw new DomainError("VALIDATION", "اسم الحساب بين 1 و120 حرفاً");
  }
  return withTenant(db, tenantId, async (tx) => {
    await tx.query("SELECT app.acc_update_account($1, $2, $3, $4)", [id, name ?? null, input.isActive ?? null, input.isGroup ?? null]);
    const account = await readAccount(tx, id);
    if (!account) throw new DomainError("NOT_FOUND", "الحساب غير موجود");
    return account;
  });
}
