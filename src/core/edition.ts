// الإصدار التجاري الحالي. النواة تخدم كل القطاعات، لكن كل إصدار يُباع منفصلاً:
// هذا الإعداد الداخلي يحدد القطاع الذي يراه الزبون، ويخفي اختيار القطاعات من الواجهة.
// لإطلاق إصدار آخر لاحقاً (ألبسة/عدد/منزلية): غيّر sector والنصوص هنا فقط — بلا تغيير في النواة.
import type { SectorId } from "./presets/types";

export const EDITION = {
  id: "warehouse",
  sector: "warehouse" satisfies SectorId as SectorId,
  name: "المستودع",
  fullName: "المستودع — إدارة المستودعات والمخزون",
  tagline: "إدارة المستودعات والمخزون",
  /** إظهار شاشة اختيار/تبديل القطاعات (معطّل في الإصدارات المنفصلة). */
  showSectorSetup: false,
} as const;

/** القطاعات التي تظهر في الواجهة لهذا المتجر: قطاع الإصدار وحده متى كان مفعّلاً. */
export function visibleSectors(tenantSectors: readonly SectorId[]): SectorId[] {
  if (EDITION.showSectorSetup) return [...tenantSectors];
  return tenantSectors.includes(EDITION.sector) ? [EDITION.sector] : tenantSectors.slice(0, 1);
}
