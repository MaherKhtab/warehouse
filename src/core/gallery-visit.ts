// ما يُحسب من صفحات القوالب، وصيغته في الطلب: «auto-parts view». وحدة نقية يستعملها المتصفح والخادم.
import { GALLERY } from "./template-gallery";

export const VISIT_KINDS = ["view", "ask"] as const;
export type VisitKind = (typeof VISIT_KINDS)[number];
export interface Visit { trade: string; kind: VisitKind }
/** صفحة كل المهن. */
export const ALL_TRADES = "all";

export const visitLine = (v: Visit): string => `${v.trade} ${v.kind}`;

export function parseVisit(line: string): Visit | null {
  const [trade = "", kind = "", ...rest] = line.trim().split(" ");
  const known = trade === ALL_TRADES || GALLERY.some((t) => t.id === trade);
  return known && rest.length === 0 && (VISIT_KINDS as readonly string[]).includes(kind) ? { trade, kind: kind as VisitKind } : null;
}
