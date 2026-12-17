// العملاء والموردون، وقواعد الضريبة. الكتابة مباشرة تحت RLS بحد أدنى «مدير» (مشغّل في قاعدة البيانات).
import { DomainError } from "../../db/errors";
import { assertUuid, withTenant } from "../../db/tenant-context";
import type { Database, SqlClient } from "../../db/types";
import { parseDecimal } from "../../accounting/money";

export type PartyKind = "customer" | "supplier" | "both";

export interface Party {
  id: string;
  kind: PartyKind;
  code: string;
  name: string;
  phone: string | null;
  taxNumber: string | null;
  creditLimit: string | null;
  paymentTermsDays: number;
  isActive: boolean;
  /** الرصيد: موجب = على الطرف لنا (عميل)، سالب = له علينا (مورد). */
  balance: string;
}

interface PartyRow {
  id: string;
  kind: PartyKind;
  code: string;
  name: string;
  phone: string | null;
  tax_number: string | null;
  credit_limit: string | null;
  payment_terms_days: number;
  is_active: boolean;
  balance: string;
}

const PARTY_SELECT = `SELECT p.id, p.kind, p.code, p.name, p.phone, p.tax_number, p.credit_limit::text AS credit_limit,
         p.payment_terms_days, p.is_active,
         (app.acc_party_balance(p.id, 'receivable') + app.acc_party_balance(p.id, 'payable'))::text AS balance
    FROM acc_parties p`;

function toParty(r: PartyRow): Party {
  return {
    id: r.id,
    kind: r.kind,
    code: r.code,
    name: r.name,
    phone: r.phone,
    taxNumber: r.tax_number,
    creditLimit: r.credit_limit,
    paymentTermsDays: Number(r.payment_terms_days),
    isActive: r.is_active,
    balance: r.balance,
  };
}

export interface PartyInput {
  kind: PartyKind;
  code: string;
  name: string;
  phone?: string;
  taxNumber?: string;
  creditLimit?: string | number | null;
  paymentTermsDays?: number;
}

function validate(input: Partial<PartyInput>): void {
  if (input.kind !== undefined && !["customer", "supplier", "both"].includes(input.kind)) {
    throw new DomainError("VALIDATION", "نوع الطرف: عميل أو مورد أو الاثنان");
  }
  if (input.code !== undefined && !/^[A-Za-z0-9_.-]{1,32}$/.test(input.code.trim())) {
    throw new DomainError("VALIDATION", "رمز الطرف حروف لاتينية وأرقام (حتى 32)");
  }
  if (input.name !== undefined && (input.name.trim().length === 0 || input.name.trim().length > 160)) {
    throw new DomainError("VALIDATION", "اسم الطرف بين 1 و160 حرفاً");
  }
  if (input.creditLimit !== undefined && input.creditLimit !== null) parseDecimal(input.creditLimit, 4, "حد الائتمان");
  const days = input.paymentTermsDays;
  if (days !== undefined && (!Number.isInteger(days) || days < 0 || days > 3650)) {
    throw new DomainError("VALIDATION", "أيام السداد بين 0 و3650");
  }
}

export async function createParty(db: Database, tenantId: string, input: PartyInput): Promise<Party> {
  validate(input);
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO acc_parties (tenant_id, kind, code, name, phone, tax_number, credit_limit, payment_terms_days)
       VALUES ($1, $2, $3, $4, $5, $6, $7::numeric, $8) RETURNING id`,
      [
        tenantId,
        input.kind,
        input.code.trim(),
        input.name.trim(),
        input.phone?.trim() || null,
        input.taxNumber?.trim() || null,
        input.creditLimit === undefined || input.creditLimit === null ? null : String(input.creditLimit),
        input.paymentTermsDays ?? 0,
      ],
    );
    const r = await tx.query<PartyRow>(`${PARTY_SELECT} WHERE p.id = $1`, [rows[0]!.id]);
    return toParty(r.rows[0]!);
  });
}

export async function updateParty(
  db: Database,
  tenantId: string,
  id: string,
  input: Partial<Omit<PartyInput, "kind" | "code">> & { isActive?: boolean },
): Promise<Party> {
  assertUuid(id, "partyId");
  validate(input);
  return withTenant(db, tenantId, async (tx) => {
    const sets: string[] = [];
    const params: unknown[] = [id];
    const set = (col: string, v: unknown, cast = "") => {
      params.push(v);
      sets.push(`${col} = $${params.length}${cast}`);
    };
    if (input.name !== undefined) set("name", input.name.trim());
    if (input.phone !== undefined) set("phone", input.phone.trim() || null);
    if (input.taxNumber !== undefined) set("tax_number", input.taxNumber.trim() || null);
    if (input.creditLimit !== undefined) set("credit_limit", input.creditLimit === null ? null : String(input.creditLimit), "::numeric");
    if (input.paymentTermsDays !== undefined) set("payment_terms_days", input.paymentTermsDays);
    if (input.isActive !== undefined) set("is_active", input.isActive);
    if (sets.length > 0) {
      const res = await tx.query<{ id: string }>(`UPDATE acc_parties SET ${sets.join(", ")} WHERE id = $1 RETURNING id`, params);
      if (!res.rows[0]) throw new DomainError("NOT_FOUND", "الطرف غير موجود");
    }
    const r = await tx.query<PartyRow>(`${PARTY_SELECT} WHERE p.id = $1`, [id]);
    if (!r.rows[0]) throw new DomainError("NOT_FOUND", "الطرف غير موجود");
    return toParty(r.rows[0]);
  });
}

export async function listParties(db: Database, tenantId: string, filter: { kind?: "customer" | "supplier" } = {}): Promise<Party[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<PartyRow>(
      `${PARTY_SELECT} WHERE $1::text IS NULL OR p.kind = $1 OR p.kind = 'both' ORDER BY p.name`,
      [filter.kind ?? null],
    );
    return rows.map(toParty);
  });
}

export async function getParty(db: Database, tenantId: string, id: string): Promise<Party | null> {
  assertUuid(id, "partyId");
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<PartyRow>(`${PARTY_SELECT} WHERE p.id = $1`, [id]);
    return rows[0] ? toParty(rows[0]) : null;
  });
}

// ── الضرائب ──

export interface TaxRule {
  id: string;
  code: string;
  name: string;
  scope: "sales" | "purchase";
  rate: string;
  priceIncludesTax: boolean;
  accountId: string;
  isActive: boolean;
}

export async function createTaxRule(
  db: Database,
  tenantId: string,
  input: { code: string; name: string; scope: "sales" | "purchase"; rate: string | number; priceIncludesTax?: boolean; accountId?: string },
): Promise<TaxRule> {
  if (!/^[A-Za-z0-9_.-]{1,32}$/.test(input.code.trim())) throw new DomainError("VALIDATION", "رمز الضريبة غير صالح");
  if (input.scope !== "sales" && input.scope !== "purchase") throw new DomainError("VALIDATION", "نطاق الضريبة: مبيعات أو مشتريات");
  const rate = parseDecimal(input.rate, 4, "نسبة الضريبة");
  if (rate < parseDecimal(0, 4) || rate > parseDecimal(100, 4)) throw new DomainError("VALIDATION", "نسبة الضريبة بين 0 و100");
  if (input.accountId !== undefined) assertUuid(input.accountId, "accountId");
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO acc_tax_rules (tenant_id, code, name, scope, rate, price_includes_tax, account_id)
       VALUES ($1, $2, $3, $4, $5::numeric, $6, $7) RETURNING id`,
      [tenantId, input.code.trim(), input.name.trim(), input.scope, String(input.rate), input.priceIncludesTax === true, input.accountId ?? null],
    );
    return (await readTaxRules(tx, rows[0]!.id))[0]!;
  });
}

async function readTaxRules(tx: SqlClient, id?: string): Promise<TaxRule[]> {
  const { rows } = await tx.query<{
    id: string; code: string; name: string; scope: "sales" | "purchase"; rate: string; price_includes_tax: boolean; account_id: string; is_active: boolean;
  }>(
    `SELECT id, code, name, scope, rate::text AS rate, price_includes_tax, account_id, is_active FROM acc_tax_rules
      WHERE $1::uuid IS NULL OR id = $1 ORDER BY scope, code`,
    [id ?? null],
  );
  return rows.map((r) => ({
    id: r.id, code: r.code, name: r.name, scope: r.scope, rate: r.rate,
    priceIncludesTax: r.price_includes_tax, accountId: r.account_id, isActive: r.is_active,
  }));
}

export async function listTaxRules(db: Database, tenantId: string): Promise<TaxRule[]> {
  return withTenant(db, tenantId, (tx) => readTaxRules(tx));
}

export async function setTaxRuleActive(db: Database, tenantId: string, id: string, isActive: boolean): Promise<void> {
  assertUuid(id, "taxRuleId");
  await withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query("UPDATE acc_tax_rules SET is_active = $2 WHERE id = $1 RETURNING id", [id, isActive]);
    if (!rows[0]) throw new DomainError("NOT_FOUND", "قاعدة الضريبة غير موجودة");
  });
}
