// التقسيط: جدول أقساط على فاتورة بيع آجلة. السداد = سندات القبض المخصصة للفاتورة (ومرتجعاتها الآجلة)،
// فتُحسب حالة كل قسط من المسدَّد منذ إنشاء الخطة، بالترتيب: الأقدم أولاً.
import { DomainError } from "../../db/errors";
import { assertUuid, withTenant } from "../../db/tenant-context";
import type { Database, SqlClient } from "../../db/types";
import { formatMoney, parseMoney } from "../../accounting/money";
import { assertIsoDate, optionalText, positiveMoney, toDate, type Amount } from "./shared";

export type InstallmentFrequency = "month" | "week";
export type InstallmentState = "paid" | "partial" | "due" | "overdue" | "upcoming";

export const INSTALLMENT_STATE_LABELS: Readonly<Record<InstallmentState, string>> = {
  paid: "مسدَّد",
  partial: "مسدَّد جزئياً",
  due: "مستحق اليوم",
  overdue: "متأخر",
  upcoming: "قادم",
};

export interface Installment {
  seq: number;
  dueDate: string;
  amount: string;
  paid: string;
  remaining: string;
  state: InstallmentState;
}

export interface InstallmentPlan {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  partyId: string;
  partyName: string;
  partyPhone: string | null;
  total: string;
  paid: string;
  remaining: string;
  frequency: InstallmentFrequency;
  status: "active" | "cancelled";
  notes: string | null;
  createdAt: Date;
  installments: Installment[];
  /** أقرب قسط غير مسدد. */
  next: Installment | null;
  overdueAmount: string;
}

/** يوزّع المسدَّد على الأقساط بالترتيب ويحدد حالة كل قسط في تاريخ معيّن. دالة نقية (تُختبر وحدها). */
export function scheduleState(
  installments: readonly { seq: number; dueDate: string; amount: string }[],
  paidTotal: string,
  today: string,
): Installment[] {
  let left = parseMoney(paidTotal);
  return installments.map((i) => {
    const amount = parseMoney(i.amount);
    const paid = left >= amount ? amount : left > BigInt(0) ? left : BigInt(0);
    left -= paid;
    const remaining = amount - paid;
    const state: InstallmentState =
      remaining === BigInt(0) ? "paid" : i.dueDate < today ? "overdue" : i.dueDate === today ? "due" : paid > BigInt(0) ? "partial" : "upcoming";
    return { seq: i.seq, dueDate: i.dueDate, amount: formatMoney(amount), paid: formatMoney(paid), remaining: formatMoney(remaining), state };
  });
}

interface PlanRow {
  id: string; invoice_id: string; invoice_number: string; party_id: string; party_name: string; party_phone: string | null;
  total: string; open_now: string; frequency: InstallmentFrequency; status: "active" | "cancelled"; notes: string | null;
  created_at: Date | string;
}

async function readPlans(tx: SqlClient, where: string, params: unknown[], today: string): Promise<InstallmentPlan[]> {
  const { rows } = await tx.query<PlanRow>(
    `SELECT pl.id, pl.invoice_id, i.display_number AS invoice_number, pl.party_id, p.name AS party_name, p.phone AS party_phone,
            pl.total::text AS total, app.acc_invoice_open_amount(pl.invoice_id)::text AS open_now, pl.frequency, pl.status,
            pl.notes, pl.created_at
       FROM acc_installment_plans pl
       JOIN acc_invoices i ON i.tenant_id = pl.tenant_id AND i.id = pl.invoice_id
       JOIN acc_parties p ON p.tenant_id = pl.tenant_id AND p.id = pl.party_id
      WHERE ${where}
      ORDER BY pl.created_at DESC`,
    params,
  );
  if (rows.length === 0) return [];
  const { rows: items } = await tx.query<{ plan_id: string; seq: number; due_date: string; amount: string }>(
    `SELECT plan_id, seq, due_date::text AS due_date, amount::text AS amount FROM acc_installments
      WHERE plan_id = ANY ($1::uuid[]) ORDER BY plan_id, seq`,
    [rows.map((r) => r.id)],
  );
  return rows.map((r) => {
    const total = parseMoney(r.total);
    const open = parseMoney(r.open_now);
    const paidRaw = total - open;
    const paid = paidRaw < BigInt(0) ? BigInt(0) : paidRaw > total ? total : paidRaw;
    const installments = scheduleState(
      items.filter((x) => x.plan_id === r.id).map((x) => ({ seq: Number(x.seq), dueDate: x.due_date, amount: x.amount })),
      formatMoney(paid),
      today,
    );
    const overdue = installments.filter((x) => x.state === "overdue").reduce((s, x) => s + parseMoney(x.remaining), BigInt(0));
    return {
      id: r.id, invoiceId: r.invoice_id, invoiceNumber: r.invoice_number, partyId: r.party_id, partyName: r.party_name,
      partyPhone: r.party_phone, total: formatMoney(total), paid: formatMoney(paid), remaining: formatMoney(total - paid),
      frequency: r.frequency, status: r.status, notes: r.notes, createdAt: toDate(r.created_at), installments,
      next: installments.find((x) => x.state !== "paid") ?? null, overdueAmount: formatMoney(overdue),
    };
  });
}

export interface CreatePlanInput {
  invoiceId: string;
  count?: number;
  firstDue: string;
  frequency?: InstallmentFrequency;
  notes?: string;
  /** مبالغ مخصصة (مجموعها = المتبقي على الفاتورة). */
  amounts?: readonly Amount[];
}

export async function createInstallmentPlan(db: Database, tenantId: string, input: CreatePlanInput, today: string): Promise<InstallmentPlan> {
  assertUuid(input.invoiceId, "invoiceId");
  const amounts = input.amounts?.map((a, i) => positiveMoney(a, `القسط ${i + 1}`));
  const count = amounts?.length ?? input.count;
  if (!count || !Number.isInteger(count) || count < 1 || count > 120) throw new DomainError("VALIDATION", "عدد الأقساط بين 1 و120");
  const doc = {
    invoice_id: input.invoiceId,
    count,
    first_due: assertIsoDate(input.firstDue, "تاريخ القسط الأول"),
    frequency: input.frequency ?? "month",
    notes: optionalText(input.notes, 500, "الملاحظات"),
    amounts: amounts ?? null,
  };
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>("SELECT app.acc_create_installment_plan($1::jsonb) AS id", [JSON.stringify(doc)]);
    return (await readPlans(tx, "pl.id = $1", [rows[0]!.id], assertIsoDate(today)))[0]!;
  });
}

export async function cancelInstallmentPlan(db: Database, tenantId: string, planId: string): Promise<void> {
  assertUuid(planId, "planId");
  await withTenant(db, tenantId, (tx) => tx.query("SELECT app.acc_cancel_installment_plan($1)", [planId]));
}

/** خطة الفاتورة القائمة (أو null). */
export async function getInvoicePlan(db: Database, tenantId: string, invoiceId: string, today: string): Promise<InstallmentPlan | null> {
  assertUuid(invoiceId, "invoiceId");
  return withTenant(db, tenantId, async (tx) => (await readPlans(tx, "pl.invoice_id = $1 AND pl.status = 'active'", [invoiceId], assertIsoDate(today)))[0] ?? null);
}

/** الخطط القائمة (لطرف أو للكل)، مع حالة كل قسط اليوم. */
export async function listInstallmentPlans(
  db: Database,
  tenantId: string,
  today: string,
  filter: { partyId?: string } = {},
): Promise<InstallmentPlan[]> {
  if (filter.partyId) assertUuid(filter.partyId, "partyId");
  return withTenant(db, tenantId, (tx) =>
    readPlans(tx, "pl.status = 'active' AND ($1::uuid IS NULL OR pl.party_id = $1)", [filter.partyId ?? null], assertIsoDate(today)),
  );
}

export interface DueInstallment {
  planId: string;
  invoiceId: string;
  invoiceNumber: string;
  partyId: string;
  partyName: string;
  partyPhone: string | null;
  seq: number;
  dueDate: string;
  remaining: string;
  state: InstallmentState;
}

/** الأقساط المتأخرة والمستحقة خلال عدد أيام (للتذكير بواتساب). */
export async function dueInstallments(db: Database, tenantId: string, today: string, withinDays = 7): Promise<DueInstallment[]> {
  const plans = await listInstallmentPlans(db, tenantId, today);
  const horizon = new Date(`${assertIsoDate(today)}T00:00:00Z`);
  horizon.setUTCDate(horizon.getUTCDate() + Math.max(0, Math.min(withinDays, 365)));
  const until = horizon.toISOString().slice(0, 10);
  return plans
    .flatMap((p) =>
      p.installments
        .filter((i) => i.state !== "paid" && i.dueDate <= until)
        .map((i) => ({
          planId: p.id, invoiceId: p.invoiceId, invoiceNumber: p.invoiceNumber, partyId: p.partyId, partyName: p.partyName,
          partyPhone: p.partyPhone, seq: i.seq, dueDate: i.dueDate, remaining: i.remaining, state: i.state,
        })),
    )
    .sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : a.seq - b.seq));
}
