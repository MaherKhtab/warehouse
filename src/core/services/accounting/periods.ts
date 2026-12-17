// الفترات الشهرية والإقفال التراكمي (المالك فقط — يُفرض في قاعدة البيانات).
// إقفال شهر يقفل كل ما قبله، وإعادة فتح شهر تفتح كل ما بعده؛ فيكفي «تاريخ إقفال» واحد.
import { withTenant } from "../../db/tenant-context";
import type { Database } from "../../db/types";
import { toDate, toMonthStart } from "./shared";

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
