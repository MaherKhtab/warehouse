"use server";
// إجراءات وحدة المحاسبة. كل إجراء: متجر نشط + ميزة «المحاسبة» مفتوحة + دور كافٍ، ثم الخدمة
// (والدور والقواعد مفروضة مجدداً في قاعدة البيانات). المستندات والقيود للمدير؛ الإعدادات والشجرة والإقفال للمالك.
import { revalidatePath } from "next/cache";
import { createAccount, updateAccount } from "@/core/services/accounting/accounts";
import { postInvoice, postVoucher, type InvoiceKind, type PaymentMode } from "@/core/services/accounting/documents";
import { postManualEntry, reverseEntry } from "@/core/services/accounting/journal";
import { createParty, createTaxRule, setTaxRuleActive, type PartyKind } from "@/core/services/accounting/parties";
import { closePeriod, reopenPeriod } from "@/core/services/accounting/periods";
import { updateAccountingSettings } from "@/core/services/accounting/settings";
import { isUiLevel } from "@/core/accounting/types";
import type { ActionState } from "@/lib/action-state";
import { fail, ok, optionalText, text, toErrorState } from "../action-utils";
import { requireFeature } from "../auth/session";

function done(message: string): ActionState {
  revalidatePath("/accounting", "layout");
  return ok(message);
}

/** سطور متعددة: حقول بالاسم نفسه مكررة؛ يُتجاهل السطر إن كان حقله الأول فارغاً. */
function rows(fd: FormData, ...names: string[]): Record<string, string>[] {
  const cols = names.map((n) => fd.getAll(n).map((v) => (typeof v === "string" ? v.trim() : "")));
  const count = Math.max(0, ...cols.map((c) => c.length));
  const out: Record<string, string>[] = [];
  for (let i = 0; i < count; i++) {
    const row: Record<string, string> = {};
    names.forEach((n, j) => (row[n] = cols[j]?.[i] ?? ""));
    if (row[names[0] as string]) out.push(row);
  }
  return out;
}

const blank = (v: string | undefined) => (v === undefined || v === "" ? undefined : v);

// ═══════════════ الإعدادات (المالك) ═══════════════

export async function saveAccountingSettingsAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("accounting", "owner");
    const level = text(fd, "uiLevel");
    const month = optionalText(fd, "fiscalYearStartMonth");
    await updateAccountingSettings(ctx.db, ctx.tenant.id, {
      baseCurrency: optionalText(fd, "baseCurrency"),
      uiLevel: isUiLevel(level) ? level : undefined,
      fiscalYearStartMonth: month ? Number(month) : undefined,
      timezone: optionalText(fd, "timezone"),
      activate: text(fd, "activate") === "1",
    });
    return done(text(fd, "activate") === "1" ? "تم تفعيل المحاسبة" : "حُفظت الإعدادات");
  } catch (error) {
    return toErrorState(error);
  }
}

export async function createTaxRuleAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("accounting", "manager");
    const scope = text(fd, "scope") === "purchase" ? "purchase" : "sales";
    await createTaxRule(ctx.db, ctx.tenant.id, {
      code: text(fd, "code"),
      name: text(fd, "name"),
      scope,
      rate: text(fd, "rate"),
      priceIncludesTax: text(fd, "priceIncludesTax") === "1",
    });
    return done("أُضيفت قاعدة الضريبة");
  } catch (error) {
    return toErrorState(error);
  }
}

export async function toggleTaxRuleAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("accounting", "manager");
    await setTaxRuleActive(ctx.db, ctx.tenant.id, text(fd, "id"), text(fd, "active") === "1");
    return done("تم");
  } catch (error) {
    return toErrorState(error);
  }
}

// ═══════════════ الأطراف ═══════════════

export async function createPartyAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("accounting", "manager");
    const kind = text(fd, "kind") as PartyKind;
    const terms = optionalText(fd, "paymentTermsDays");
    await createParty(ctx.db, ctx.tenant.id, {
      kind,
      code: text(fd, "code"),
      name: text(fd, "name"),
      phone: optionalText(fd, "phone"),
      taxNumber: optionalText(fd, "taxNumber"),
      creditLimit: optionalText(fd, "creditLimit") ?? null,
      paymentTermsDays: terms ? Number(terms) : 0,
    });
    return done(kind === "supplier" ? "أُضيف المورد" : "أُضيف العميل");
  } catch (error) {
    return toErrorState(error);
  }
}

// ═══════════════ الفواتير والسندات ═══════════════

export async function postInvoiceAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("accounting", "manager");
    const lines = rows(fd, "variantId", "quantity", "unitPrice", "discount", "taxRuleId");
    if (lines.length === 0) return fail("أضف صنفاً واحداً على الأقل");
    const inv = await postInvoice(ctx.db, ctx.tenant.id, {
      kind: text(fd, "kind") as InvoiceKind,
      date: optionalText(fd, "date"),
      paymentMode: text(fd, "paymentMode") as PaymentMode,
      partyId: optionalText(fd, "partyId"),
      cashAccountId: optionalText(fd, "cashAccountId"),
      locationId: optionalText(fd, "locationId"),
      discount: optionalText(fd, "discount"),
      reference: optionalText(fd, "reference"),
      notes: optionalText(fd, "notes"),
      idempotencyKey: optionalText(fd, "idempotencyKey"),
      lines: lines.map((l) => ({
        variantId: l.variantId,
        quantity: l.quantity ?? "",
        unitPrice: l.unitPrice,
        discount: blank(l.discount),
        taxRuleId: blank(l.taxRuleId),
      })),
    });
    revalidatePath("/stock");
    return done(`رُحّلت ${inv.displayNumber} بمبلغ ${inv.total}`);
  } catch (error) {
    return toErrorState(error);
  }
}

/** مرتجع من فاتورة أصلية: كمية لكل سطر أصلي (originalLineId + quantity). */
export async function postReturnAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("accounting", "manager");
    const lines = rows(fd, "originalLineId", "quantity").filter((l) => l.quantity && Number(l.quantity) > 0);
    if (lines.length === 0) return fail("أدخل كمية مرتجعة لسطر واحد على الأقل");
    const inv = await postInvoice(ctx.db, ctx.tenant.id, {
      kind: text(fd, "kind") as InvoiceKind,
      paymentMode: text(fd, "paymentMode") as PaymentMode,
      cashAccountId: optionalText(fd, "cashAccountId"),
      locationId: optionalText(fd, "locationId"),
      originalInvoiceId: text(fd, "originalInvoiceId"),
      idempotencyKey: optionalText(fd, "idempotencyKey"),
      lines: lines.map((l) => ({ originalLineId: l.originalLineId, quantity: l.quantity ?? "" })),
    });
    revalidatePath("/stock");
    return done(`رُحّل المرتجع ${inv.displayNumber} بمبلغ ${inv.total}`);
  } catch (error) {
    return toErrorState(error);
  }
}

export async function postVoucherAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("accounting", "manager");
    const target = text(fd, "target"); // party:<id> أو account:<id>
    const [type, id] = target.split(":");
    const invoiceId = optionalText(fd, "invoiceId");
    const amount = text(fd, "amount");
    const v = await postVoucher(ctx.db, ctx.tenant.id, {
      kind: text(fd, "kind") === "payment" ? "payment" : "receipt",
      date: optionalText(fd, "date"),
      partyId: type === "party" ? id : undefined,
      counterAccountId: type === "account" ? id : undefined,
      cashAccountId: text(fd, "cashAccountId"),
      amount,
      memo: optionalText(fd, "memo"),
      reference: optionalText(fd, "reference"),
      idempotencyKey: optionalText(fd, "idempotencyKey"),
      allocations: invoiceId ? [{ invoiceId, amount: optionalText(fd, "allocationAmount") ?? amount }] : [],
    });
    return done(`رُحّل ${v.displayNumber}`);
  } catch (error) {
    return toErrorState(error);
  }
}

// ═══════════════ الشجرة والقيود والفترات ═══════════════

export async function createAccountAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("accounting", "owner");
    const cash = text(fd, "cashKind");
    await createAccount(ctx.db, ctx.tenant.id, {
      parentId: text(fd, "parentId"),
      code: text(fd, "code"),
      name: text(fd, "name"),
      isGroup: text(fd, "isGroup") === "1",
      cashKind: cash === "cash" || cash === "bank" ? cash : undefined,
    });
    return done("أُضيف الحساب");
  } catch (error) {
    return toErrorState(error);
  }
}

export async function setAccountActiveAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("accounting", "owner");
    await updateAccount(ctx.db, ctx.tenant.id, text(fd, "id"), { isActive: text(fd, "active") === "1" });
    return done("تم");
  } catch (error) {
    return toErrorState(error);
  }
}

export async function postManualEntryAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("accounting", "manager");
    const lines = rows(fd, "accountId", "debit", "credit", "lineMemo");
    const e = await postManualEntry(ctx.db, ctx.tenant.id, {
      date: optionalText(fd, "date"),
      memo: text(fd, "memo"),
      reference: optionalText(fd, "reference"),
      currency: optionalText(fd, "currency"),
      exchangeRate: optionalText(fd, "exchangeRate"),
      idempotencyKey: optionalText(fd, "idempotencyKey"),
      lines: lines.map((l) => ({ accountId: l.accountId ?? "", debit: blank(l.debit), credit: blank(l.credit), memo: blank(l.lineMemo) })),
    });
    return done(`رُحّل القيد رقم ${e.number}`);
  } catch (error) {
    return toErrorState(error);
  }
}

export async function reverseEntryAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("accounting", "manager");
    const e = await reverseEntry(ctx.db, ctx.tenant.id, text(fd, "entryId"), { reason: optionalText(fd, "reason") });
    return done(`رُحّل القيد العكسي رقم ${e.number}`);
  } catch (error) {
    return toErrorState(error);
  }
}

export async function closePeriodAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("accounting", "owner");
    const lock = await closePeriod(ctx.db, ctx.tenant.id, text(fd, "month"));
    return done(`أُقفلت الدفاتر حتى ${lock}`);
  } catch (error) {
    return toErrorState(error);
  }
}

export async function reopenPeriodAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("accounting", "owner");
    const lock = await reopenPeriod(ctx.db, ctx.tenant.id, text(fd, "month"));
    return done(lock ? `الدفاتر مقفلة الآن حتى ${lock}` : "لا توجد فترة مقفلة الآن");
  } catch (error) {
    return toErrorState(error);
  }
}
