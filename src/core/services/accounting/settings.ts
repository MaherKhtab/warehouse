// إعدادات المحاسبة لكل متجر. القراءة لأي عضو (RLS)، والتغيير للمالك عبر app.acc_update_settings.
import { DomainError } from "../../db/errors";
import { withTenant } from "../../db/tenant-context";
import type { Database, SqlClient } from "../../db/types";
import { currencyDecimals, normalizeCurrency } from "../../accounting/currency";
import { isUiLevel, type UiLevel } from "../../accounting/types";
import { toDate } from "./shared";

export interface AccountingSettings {
  baseCurrency: string;
  /** خانات العملة الأساسية. */
  decimals: number;
  costingMethod: "avco";
  fiscalYearStartMonth: number;
  uiLevel: UiLevel;
  /** متى أكّد المالك التفعيل (null = لم يفعّل الواجهة بعد؛ المحرك يعمل على أي حال). */
  activatedAt: Date | null;
  /** آخر يوم مقفل (null = لا إقفال). */
  lockDate: string | null;
  /** المنطقة الزمنية للمتجر: تاريخ قيد الحركة = يومها المحلي (افتراضياً Asia/Damascus). */
  timezone: string;
  /** وضع الكاشير: الموظف يبيع ويقبض من العملاء (يقرّره المالك). */
  cashierStaff: boolean;
}

interface SettingsRow {
  base_currency: string;
  costing_method: "avco";
  fiscal_year_start_month: number;
  ui_level: string;
  activated_at: Date | string | null;
  lock_date: string | null;
  timezone: string;
  cashier_staff: boolean;
}

/** داخل معاملة قائمة (السياق مضبوط). */
export async function readSettings(tx: SqlClient): Promise<AccountingSettings> {
  const { rows } = await tx.query<SettingsRow>(
    `SELECT base_currency, costing_method, fiscal_year_start_month, ui_level, activated_at, timezone, cashier_staff,
            app.acc_lock_date()::text AS lock_date
       FROM acc_settings`,
  );
  const r = rows[0];
  if (!r) throw new DomainError("NOT_FOUND", "إعدادات المحاسبة غير مهيأة لهذا المتجر");
  return {
    baseCurrency: r.base_currency,
    decimals: currencyDecimals(r.base_currency),
    costingMethod: r.costing_method,
    fiscalYearStartMonth: Number(r.fiscal_year_start_month),
    uiLevel: isUiLevel(r.ui_level) ? r.ui_level : "basic",
    activatedAt: r.activated_at ? toDate(r.activated_at) : null,
    lockDate: r.lock_date,
    timezone: r.timezone,
    cashierStaff: r.cashier_staff === true,
  };
}

export async function getAccountingSettings(db: Database, tenantId: string): Promise<AccountingSettings> {
  return withTenant(db, tenantId, readSettings);
}

export interface UpdateSettingsInput {
  baseCurrency?: string;
  uiLevel?: UiLevel;
  fiscalYearStartMonth?: number;
  /** تأكيد التفعيل (مرة واحدة؛ لا يلغيه تكراره). */
  activate?: boolean;
  /** منطقة IANA مثل Asia/Damascus أو Europe/Istanbul. */
  timezone?: string;
}

export async function updateAccountingSettings(
  db: Database,
  tenantId: string,
  input: UpdateSettingsInput,
): Promise<AccountingSettings> {
  let currency: string | null = null;
  if (input.baseCurrency !== undefined) {
    currency = normalizeCurrency(input.baseCurrency);
    if (!currency) throw new DomainError("VALIDATION", "رمز العملة غير صالح (ثلاثة أحرف لاتينية مثل SYP أو USD)");
  }
  if (input.uiLevel !== undefined && !isUiLevel(input.uiLevel)) {
    throw new DomainError("VALIDATION", "مستوى الواجهة غير معروف");
  }
  const month = input.fiscalYearStartMonth;
  if (month !== undefined && (!Number.isInteger(month) || month < 1 || month > 12)) {
    throw new DomainError("VALIDATION", "شهر بداية السنة المالية بين 1 و12");
  }
  const timezone = input.timezone?.trim();
  if (timezone !== undefined && !/^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$/.test(timezone)) {
    throw new DomainError("VALIDATION", "المنطقة الزمنية غير صالحة (مثال: Asia/Damascus)");
  }
  return withTenant(db, tenantId, async (tx) => {
    await tx.query("SELECT app.acc_update_settings($1, $2, $3::int, $4, $5)", [
      currency,
      input.uiLevel ?? null,
      month ?? null,
      input.activate === true,
      timezone ?? null,
    ]);
    return readSettings(tx);
  });
}

/** وضع الكاشير (المالك فقط): يسمح للموظف ببيع البضاعة وقبض المبالغ من العملاء دون باقي المحاسبة. */
export async function setCashierMode(db: Database, tenantId: string, on: boolean): Promise<AccountingSettings> {
  return withTenant(db, tenantId, async (tx) => {
    await tx.query("SELECT app.acc_set_cashier_mode($1)", [on === true]);
    return readSettings(tx);
  });
}
