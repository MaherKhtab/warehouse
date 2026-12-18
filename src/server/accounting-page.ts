// سياق صفحات المحاسبة: متجر نشط + ميزة «المحاسبة» مفتوحة + دور مدير فأعلى + إعدادات المتجر.
// يعيد سبب المنع بدل رمي خطأ، فتعرض الصفحة رسالة واضحة بدل صفحة خطأ.
import type { UiLevel } from "@/core/accounting/types";
import { hasRole, type MemberRole } from "@/core/roles";
import { getAccountingSettings, type AccountingSettings } from "@/core/services/accounting/settings";
import { getFeatures, requireStore, type StoreContext } from "./auth/session";

export type AccountingGate =
  | { ok: true; ctx: StoreContext; settings: AccountingSettings; isOwner: boolean }
  | { ok: false; reason: "feature" | "role" | "level"; need?: UiLevel | MemberRole };

const LEVEL_RANK: Readonly<Record<UiLevel, number>> = { basic: 1, standard: 2, advanced: 3 };

/** هل يُظهر مستوى المتجر هذا الجزء؟ */
export function levelAllows(level: UiLevel, min: UiLevel): boolean {
  return LEVEL_RANK[level] >= LEVEL_RANK[min];
}

export async function accountingGate(opts: { minRole?: MemberRole; minLevel?: UiLevel } = {}): Promise<AccountingGate> {
  const ctx = await requireStore();
  if (!(await getFeatures()).has("accounting")) return { ok: false, reason: "feature" };
  const minRole = opts.minRole ?? "manager";
  if (!hasRole(ctx.role, minRole)) return { ok: false, reason: "role", need: minRole };
  const settings = await getAccountingSettings(ctx.db, ctx.tenant.id);
  if (opts.minLevel && !levelAllows(settings.uiLevel, opts.minLevel)) return { ok: false, reason: "level", need: opts.minLevel };
  return { ok: true, ctx, settings, isOwner: ctx.role === "owner" };
}
