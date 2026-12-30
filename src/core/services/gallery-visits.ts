// أرقام صفحات قوالب المهن، باتصال مالك الجداول: دور التطبيق لا يرى الجدول.
import { withoutTenant } from "../db/tenant-context";
import type { Database } from "../db/types";
import { ALL_TRADES, type Visit } from "../gallery-visit";
import { GALLERY } from "../template-gallery";

export interface VisitCount extends Visit { day: string; n: number }

export async function addVisits(admin: Database, rows: readonly VisitCount[]): Promise<void> {
  if (!rows.length) return;
  await withoutTenant(admin, (tx) =>
    tx.query(
      `INSERT INTO gallery_visits (day, trade, kind, n) SELECT * FROM unnest($1::date[], $2::text[], $3::text[], $4::int[])
       ON CONFLICT (day, trade, kind) DO UPDATE SET n = gallery_visits.n + EXCLUDED.n`,
      [rows.map((r) => r.day), rows.map((r) => r.trade), rows.map((r) => r.kind), rows.map((r) => r.n)],
    ));
}

export interface TradeInterest { id: string; name: string; views: number; asks: number }
export interface VisitReport {
  /** الأكثر زيارة أولاً، ثم الأكثر طلباً. كل مهنة مذكورة ولو بصفر. */
  trades: TradeInterest[];
  views: number;
  asks: number;
  /** زيارات صفحة كل المهن. */
  index: number;
}

/** since: أول يوم يُحسب (YYYY-MM-DD). */
export async function visitReport(admin: Database, since: string): Promise<VisitReport> {
  const { rows } = await withoutTenant(admin, (tx) =>
    tx.query<{ trade: string; kind: string; n: number | string }>("SELECT trade, kind, sum(n) AS n FROM gallery_visits WHERE day >= $1::date GROUP BY trade, kind", [since]));
  const of = (trade: string, kind: string) => Number(rows.find((r) => r.trade === trade && r.kind === kind)?.n ?? 0);
  const trades = GALLERY.map((t) => ({ id: t.id, name: t.name, views: of(t.id, "view"), asks: of(t.id, "ask") })).sort((a, b) => b.views - a.views || b.asks - a.asks);
  const total = (k: "views" | "asks") => trades.reduce((s, t) => s + t[k], 0);
  return { trades, views: total("views"), asks: total("asks"), index: of(ALL_TRADES, "view") };
}
