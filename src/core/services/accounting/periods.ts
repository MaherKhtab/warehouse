// الفترات الشهرية والإقفال التراكمي (المالك فقط — يُفرض في قاعدة البيانات).
// إقفال شهر يقفل كل ما قبله، وإعادة فتح شهر تفتح كل ما بعده؛ فيكفي «تاريخ إقفال» واحد.
import { withTenant } from "../../db/tenant-context";
import type { Database } from "../../db/types";
import { assertIsoDate, toDate, toMonthStart } from "./shared";

export interface AccountingPeriod {
  startsOn: string;
  endsOn: string;
  status: "open" | "closed";
  closedAt: Date | null;
  closedBy: string | null;
  entries: number;
}

export async function listPeriods(db: Database, tenantId: string): Promise<AccountingPeriod[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{
      starts_on: string;
      ends_on: string;
      status: "open" | "closed";
      closed_at: Date | string | null;
      closed_by: string | null;
      entries: number;
    }>(
      `SELECT p.starts_on::text AS starts_on, p.ends_on::text AS ends_on, p.status, p.closed_at, p.closed_by,
              (SELECT count(*)::int FROM acc_journal_entries e WHERE e.tenant_id = p.tenant_id AND e.period_start = p.starts_on) AS entries
         FROM acc_periods p
        ORDER BY p.starts_on DESC`,
    );
    return rows.map((r) => ({
      startsOn: r.starts_on,
      endsOn: r.ends_on,
      status: r.status,
      closedAt: r.closed_at ? toDate(r.closed_at) : null,
      closedBy: r.closed_by,
      entries: Number(r.entries),
    }));
  });
}

/** يقفل حتى نهاية الشهر (YYYY-MM أو أي يوم فيه). يعيد تاريخ الإقفال الجديد. */
export async function closePeriod(db: Database, tenantId: string, month: string): Promise<string | null> {
  const start = toMonthStart(month);
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ lock: string | null }>("SELECT app.acc_close_period($1::date)::text AS lock", [start]);
    return rows[0]?.lock ?? null;
  });
}

/** يعيد فتح الشهر وما بعده. يعيد تاريخ الإقفال الجديد (null = لا إقفال). */
export async function reopenPeriod(db: Database, tenantId: string, month: string): Promise<string | null> {
  const start = toMonthStart(month);
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ lock: string | null }>("SELECT app.acc_reopen_period($1::date)::text AS lock", [start]);
    return rows[0]?.lock ?? null;
  });
}

export interface FiscalYearClose {
  yearEnd: string;
  entryId: string;
  entryNumber: number;
  /** صافي الربح المُرحَّل للأرباح المحتجزة (سالب = خسارة). */
  netProfit: string;
  reversed: boolean;
  postedAt: Date;
}

/** قيود الإقفال السنوي (القائمة والملغاة). */
export async function listFiscalYearCloses(db: Database, tenantId: string): Promise<FiscalYearClose[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{
      entry_date: string; id: string; number: number; net: string; reversed: boolean; posted_at: Date | string;
    }>(
      `SELECT e.entry_date::text AS entry_date, e.id, e.number,
              coalesce((SELECT sum(l.credit - l.debit) FROM acc_journal_lines l
                          JOIN acc_accounts a ON a.tenant_id = l.tenant_id AND a.id = l.account_id AND a.system_key = 'retained_earnings'
                         WHERE l.tenant_id = e.tenant_id AND l.entry_id = e.id), 0)::text AS net,
              EXISTS (SELECT 1 FROM acc_journal_entries x WHERE x.tenant_id = e.tenant_id AND x.reverses_entry_id = e.id) AS reversed,
              e.posted_at
         FROM acc_journal_entries e
        WHERE e.source_type = 'closing'
        ORDER BY e.entry_date DESC, e.number DESC`,
    );
    return rows.map((r) => ({
      yearEnd: r.entry_date, entryId: r.id, entryNumber: Number(r.number), netProfit: r.net, reversed: r.reversed, postedAt: toDate(r.posted_at),
    }));
  });
}

/** آخر يوم في السنة المالية التي تحتوي التاريخ، حسب شهر بدايتها. */
export function fiscalYearEnd(date: string, startMonth: number): string {
  assertIsoDate(date);
  const [y, m] = [Number(date.slice(0, 4)), Number(date.slice(5, 7))];
  const endYear = startMonth === 1 ? y : m >= startMonth ? y + 1 : y;
  const firstOfNext = new Date(Date.UTC(endYear, startMonth - 1 + (startMonth === 1 ? 12 : 0), 1));
  firstOfNext.setUTCDate(0);
  return firstOfNext.toISOString().slice(0, 10);
}

/** إقفال السنة المالية المنتهية في التاريخ (المالك): قيد إقفال + إقفال الفترات حتى نهايتها. يعيد معرّف القيد. */
export async function closeFiscalYear(db: Database, tenantId: string, yearEnd: string, lock = true): Promise<string> {
  assertIsoDate(yearEnd, "نهاية السنة المالية");
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>("SELECT app.acc_close_fiscal_year($1::date, $2) AS id", [yearEnd, lock]);
    return rows[0]!.id;
  });
}

/** التراجع عن الإقفال السنوي (المالك). يعيد معرّف القيد العكسي. */
export async function reopenFiscalYear(db: Database, tenantId: string, yearEnd: string): Promise<string> {
  assertIsoDate(yearEnd, "نهاية السنة المالية");
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>("SELECT app.acc_reopen_fiscal_year($1::date) AS id", [yearEnd]);
    return rows[0]!.id;
  });
}
