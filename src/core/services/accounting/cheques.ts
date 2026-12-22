// الشيكات الواردة والصادرة ودورة حياتها: كل انتقال حالة قيد محاسبي في قاعدة البيانات (app.acc_cheque_action).
import { DomainError } from "../../db/errors";
import { assertUuid, withTenant } from "../../db/tenant-context";
import type { Database, SqlClient } from "../../db/types";
import { assertIsoDate, optionalText, optionalUuid, positiveMoney, toDate, type Amount } from "./shared";

export type ChequeDirection = "in" | "out";
export type ChequeStatus = "portfolio" | "deposited" | "cleared" | "bounced" | "endorsed" | "issued" | "cancelled";
export type ChequeAction = "deposit" | "clear" | "bounce" | "endorse" | "cancel";

export const CHEQUE_STATUS_LABELS: Readonly<Record<ChequeStatus, string>> = {
  portfolio: "في الحافظة",
  deposited: "مودع في البنك",
  cleared: "محصّل",
  bounced: "مرتجع",
  endorsed: "مُظهَّر لمورد",
  issued: "صادر بانتظار الصرف",
  cancelled: "ملغى",
};

export const CHEQUE_ACTION_LABELS: Readonly<Record<ChequeAction, string>> = {
  deposit: "إيداع في البنك",
  clear: "تحصيل",
  bounce: "ارتجاع",
  endorse: "تظهير لمورد",
  cancel: "إلغاء",
};

/** الإجراءات المتاحة لكل حالة واتجاه (مطابقة لقاعدة البيانات). */
export function chequeActions(direction: ChequeDirection, status: ChequeStatus): ChequeAction[] {
  if (direction === "in") {
    if (status === "portfolio") return ["deposit", "clear", "endorse", "bounce"];
    if (status === "deposited") return ["clear", "bounce"];
    return [];
  }
  return status === "issued" ? ["clear", "cancel"] : [];
}

export interface Cheque {
  id: string;
  direction: ChequeDirection;
  displayNumber: string;
  chequeNumber: string;
  bankName: string | null;
  partyId: string;
  partyName: string;
  partyPhone: string | null;
  amount: string;
  issueDate: string;
  dueDate: string;
  status: ChequeStatus;
  bankAccountId: string | null;
  endorsedTo: string | null;
  endorsedToName: string | null;
  memo: string | null;
  createdAt: Date;
}

export interface ChequeEvent {
  event: string;
  date: string;
  entryId: string | null;
  at: Date;
}

const CHEQUE_SELECT = `SELECT c.id, c.direction, c.display_number, c.cheque_number, c.bank_name, c.party_id, p.name AS party_name,
       p.phone AS party_phone, c.amount::text AS amount, c.issue_date::text AS issue_date, c.due_date::text AS due_date, c.status,
       c.bank_account_id, c.endorsed_to, e.name AS endorsed_name, c.memo, c.created_at
  FROM acc_cheques c
  JOIN acc_parties p ON p.tenant_id = c.tenant_id AND p.id = c.party_id
  LEFT JOIN acc_parties e ON e.tenant_id = c.tenant_id AND e.id = c.endorsed_to`;

interface ChequeRow {
  id: string; direction: ChequeDirection; display_number: string; cheque_number: string; bank_name: string | null;
  party_id: string; party_name: string; party_phone: string | null; amount: string; issue_date: string; due_date: string;
  status: ChequeStatus; bank_account_id: string | null; endorsed_to: string | null; endorsed_name: string | null;
  memo: string | null; created_at: Date | string;
}

function toCheque(r: ChequeRow): Cheque {
  return {
    id: r.id, direction: r.direction, displayNumber: r.display_number, chequeNumber: r.cheque_number, bankName: r.bank_name,
    partyId: r.party_id, partyName: r.party_name, partyPhone: r.party_phone, amount: r.amount, issueDate: r.issue_date,
    dueDate: r.due_date, status: r.status, bankAccountId: r.bank_account_id, endorsedTo: r.endorsed_to,
    endorsedToName: r.endorsed_name, memo: r.memo, createdAt: toDate(r.created_at),
  };
}

async function readCheque(tx: SqlClient, id: string): Promise<Cheque | null> {
  const { rows } = await tx.query<ChequeRow>(`${CHEQUE_SELECT} WHERE c.id = $1`, [id]);
  return rows[0] ? toCheque(rows[0]) : null;
}

export interface RegisterChequeInput {
  direction: ChequeDirection;
  chequeNumber: string;
  bankName?: string;
  partyId: string;
  amount: Amount;
  issueDate?: string;
  dueDate: string;
  memo?: string;
  idempotencyKey?: string;
}

/** تسجيل شيك وارد من عميل أو صادر لمورد (مدير فأعلى). */
export async function registerCheque(db: Database, tenantId: string, input: RegisterChequeInput): Promise<Cheque> {
  if (input.direction !== "in" && input.direction !== "out") throw new DomainError("VALIDATION", "اتجاه الشيك: وارد أو صادر");
  const chequeNumber = optionalText(input.chequeNumber, 40, "رقم الشيك");
  if (!chequeNumber) throw new DomainError("VALIDATION", "رقم الشيك مطلوب");
  const doc = {
    direction: input.direction,
    cheque_number: chequeNumber,
    bank_name: optionalText(input.bankName, 80, "اسم البنك"),
    party_id: optionalUuid(input.partyId, "الطرف"),
    amount: positiveMoney(input.amount, "مبلغ الشيك"),
    issue_date: input.issueDate ? assertIsoDate(input.issueDate, "تاريخ الاستلام") : null,
    due_date: assertIsoDate(input.dueDate, "تاريخ الاستحقاق"),
    memo: optionalText(input.memo, 500, "البيان"),
    idempotency_key: input.idempotencyKey ?? null,
  };
  if (!doc.party_id) throw new DomainError("VALIDATION", "اختر العميل أو المورد");
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>("SELECT app.acc_register_cheque($1::jsonb) AS id", [JSON.stringify(doc)]);
    return (await readCheque(tx, rows[0]!.id))!;
  });
}

/** انتقال حالة الشيك. يعيد الشيك بعد التحديث. */
export async function applyChequeAction(
  db: Database,
  tenantId: string,
  chequeId: string,
  action: ChequeAction,
  opts: { date?: string; bankAccountId?: string; partyId?: string } = {},
): Promise<Cheque> {
  assertUuid(chequeId, "chequeId");
  if (!(action in CHEQUE_ACTION_LABELS)) throw new DomainError("VALIDATION", "إجراء غير معروف");
  const doc = {
    date: opts.date ? assertIsoDate(opts.date) : null,
    bank_account_id: optionalUuid(opts.bankAccountId, "البنك"),
    party_id: optionalUuid(opts.partyId, "المورد"),
  };
  return withTenant(db, tenantId, async (tx) => {
    await tx.query("SELECT app.acc_cheque_action($1, $2, $3::jsonb)", [chequeId, action, JSON.stringify(doc)]);
    return (await readCheque(tx, chequeId))!;
  });
}

export async function getCheque(db: Database, tenantId: string, id: string): Promise<(Cheque & { events: ChequeEvent[] }) | null> {
  assertUuid(id, "chequeId");
  return withTenant(db, tenantId, async (tx) => {
    const cheque = await readCheque(tx, id);
    if (!cheque) return null;
    const { rows } = await tx.query<{ event: string; event_date: string; entry_id: string | null; created_at: Date | string }>(
      `SELECT event, event_date::text AS event_date, entry_id, created_at FROM acc_cheque_events WHERE cheque_id = $1 ORDER BY created_at`,
      [id],
    );
    return { ...cheque, events: rows.map((r) => ({ event: r.event, date: r.event_date, entryId: r.entry_id, at: toDate(r.created_at) })) };
  });
}

export interface ChequeFilter {
  direction?: ChequeDirection;
  /** "open" = ما لم يُحسم بعد (في الحافظة/مودع/صادر). */
  status?: ChequeStatus | "open";
  partyId?: string;
  /** المستحقة حتى هذا التاريخ (للتنبيه). */
  dueBy?: string;
  limit?: number;
}

export async function listCheques(db: Database, tenantId: string, filter: ChequeFilter = {}): Promise<Cheque[]> {
  if (filter.partyId) assertUuid(filter.partyId, "partyId");
  const dueBy = filter.dueBy ? assertIsoDate(filter.dueBy) : null;
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<ChequeRow>(
      `${CHEQUE_SELECT}
        WHERE ($1::text IS NULL OR c.direction = $1)
          AND ($2::text IS NULL OR ($2 = 'open' AND c.status IN ('portfolio', 'deposited', 'issued')) OR c.status = $2)
          AND ($3::uuid IS NULL OR c.party_id = $3 OR c.endorsed_to = $3)
          AND ($4::date IS NULL OR c.due_date <= $4::date)
        ORDER BY CASE WHEN c.status IN ('portfolio', 'deposited', 'issued') THEN 0 ELSE 1 END, c.due_date, c.created_at
        LIMIT $5`,
      [filter.direction ?? null, filter.status ?? null, filter.partyId ?? null, dueBy, Math.min(Math.max(filter.limit ?? 200, 1), 1000)],
    );
    return rows.map(toCheque);
  });
}

export interface ChequeSummary {
  inPortfolio: { count: number; amount: string };
  outIssued: { count: number; amount: string };
  dueThisWeek: number;
  overdue: number;
}

/** ملخص الحافظة للوحة: الواردة غير المحصلة، الصادرة غير المصروفة، والمستحق خلال أسبوع/المتأخر. */
export async function chequeSummary(db: Database, tenantId: string, today: string): Promise<ChequeSummary> {
  assertIsoDate(today);
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ in_n: number; in_a: string; out_n: number; out_a: string; week: number; late: number }>(
      `SELECT count(*) FILTER (WHERE direction = 'in' AND status IN ('portfolio', 'deposited'))::int AS in_n,
              coalesce(sum(amount) FILTER (WHERE direction = 'in' AND status IN ('portfolio', 'deposited')), 0)::text AS in_a,
              count(*) FILTER (WHERE direction = 'out' AND status = 'issued')::int AS out_n,
              coalesce(sum(amount) FILTER (WHERE direction = 'out' AND status = 'issued'), 0)::text AS out_a,
              count(*) FILTER (WHERE status IN ('portfolio', 'deposited', 'issued') AND due_date BETWEEN $1::date AND $1::date + 7)::int AS week,
              count(*) FILTER (WHERE status IN ('portfolio', 'deposited', 'issued') AND due_date < $1::date)::int AS late
         FROM acc_cheques`,
      [today],
    );
    const r = rows[0]!;
    return {
      inPortfolio: { count: Number(r.in_n), amount: r.in_a },
      outIssued: { count: Number(r.out_n), amount: r.out_a },
      dueThisWeek: Number(r.week),
      overdue: Number(r.late),
    };
  });
}
