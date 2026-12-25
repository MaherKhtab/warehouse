"use server";
// إجراءات وحدة المحاسبة. كل إجراء: متجر نشط + ميزة «المحاسبة» مفتوحة + دور كافٍ، ثم الخدمة
// (والدور والقواعد مفروضة مجدداً في قاعدة البيانات). المستندات والقيود للمدير؛ الإعدادات والشجرة والإقفال للمالك.
import { revalidatePath } from "next/cache";
import { createAccount, updateAccount } from "@/core/services/accounting/accounts";
import { postInvoice, postVoucher, type InvoiceKind, type PaymentMode } from "@/core/services/accounting/documents";
import { postManualEntry, reverseEntry } from "@/core/services/accounting/journal";
import { createParty, createTaxRule, setTaxRuleActive, type PartyKind } from "@/core/services/accounting/parties";
import { closeFiscalYear, closePeriod, reopenFiscalYear, reopenPeriod } from "@/core/services/accounting/periods";
import { setCashierMode, updateAccountingSettings } from "@/core/services/accounting/settings";
import { applyChequeAction, registerCheque, type ChequeAction } from "@/core/services/accounting/cheques";
import { cancelInstallmentPlan, createInstallmentPlan } from "@/core/services/accounting/installments";
import { convertQuote, saveQuote, setQuoteStatus } from "@/core/services/accounting/quotes";
import { countCash } from "@/core/services/accounting/cash-count";
import { createCashAccount, latestRates, postCashTransfer, revalueCurrency } from "@/core/services/accounting/treasury";
import { getAccountingSettings } from "@/core/services/accounting/settings";
import { assistantQuery } from "@/core/services/assistant";
import { today as storeToday } from "@/core/services/accounting/shared";
import { isUiLevel } from "@/core/accounting/types";
import type { ActionState } from "@/lib/action-state";
import { fail, ok, optionalText, text, toErrorState } from "../action-utils";
import { getFeatures, requireFeature, requireStore as requireStoreForAssistant } from "../auth/session";
import { redirect, unstable_rethrow } from "next/navigation";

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
    const lines = rows(fd, "variantId", "quantity", "unitPrice", "discount", "taxRuleId", "serialNumber");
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
        serialNumber: blank(l.serialNumber),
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
    // الموظف يقبض من العملاء في وضع الكاشير (تفرضه قاعدة البيانات)؛ الباقي للمدير
    const ctx = await requireFeature("accounting", "staff");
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
      exchangeRate: optionalText(fd, "exchangeRate"),
      memo: optionalText(fd, "memo"),
      reference: optionalText(fd, "reference"),
      idempotencyKey: optionalText(fd, "idempotencyKey"),
      allocations: invoiceId ? [{ invoiceId, amount: optionalText(fd, "allocationAmount") }] : [],
    });
    return done(v.currency ? `رُحّل ${v.displayNumber}: ${v.amountCurrency} ${v.currency} = ${v.amount}` : `رُحّل ${v.displayNumber}`);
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

// ═══════════════ وضع الكاشير ونقطة البيع ═══════════════

export async function setCashierModeAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("accounting", "owner");
    const on = text(fd, "on") === "1";
    await setCashierMode(ctx.db, ctx.tenant.id, on);
    return done(on ? "وضع الكاشير مفعّل: الموظف يبيع ويقبض" : "أُوقف وضع الكاشير");
  } catch (error) {
    return toErrorState(error);
  }
}

/** بيع سريع من نقطة البيع: سلة أصناف، نقداً أو آجلاً لعميل. متاح للموظف في وضع الكاشير. */
export async function posSaleAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  let invoiceId: string;
  try {
    const ctx = await requireFeature("accounting", "staff");
    const lines = rows(fd, "variantId", "quantity", "unitPrice", "discount", "serialNumber");
    if (lines.length === 0) return fail("السلة فارغة");
    const inv = await postInvoice(ctx.db, ctx.tenant.id, {
      kind: "sale",
      paymentMode: text(fd, "paymentMode") === "credit" ? "credit" : "cash",
      partyId: optionalText(fd, "partyId"),
      cashAccountId: optionalText(fd, "cashAccountId"),
      locationId: text(fd, "locationId"),
      discount: optionalText(fd, "discount"),
      notes: optionalText(fd, "notes"),
      idempotencyKey: optionalText(fd, "idempotencyKey"),
      lines: lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity ?? "", unitPrice: l.unitPrice, discount: blank(l.discount), serialNumber: blank(l.serialNumber) })),
    });
    invoiceId = inv.id;
    revalidatePath("/stock");
    revalidatePath("/accounting", "layout");
  } catch (error) {
    return toErrorState(error);
  }
  redirect(`/accounting/pos?last=${invoiceId}&loc=${encodeURIComponent(text(fd, "locationId"))}`);
}

// ═══════════════ الخزينة والعملات ═══════════════

export async function createCashAccountAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("accounting", "owner");
    const a = await createCashAccount(ctx.db, ctx.tenant.id, {
      name: text(fd, "name"),
      kind: text(fd, "kind") === "bank" ? "bank" : "cash",
      currency: optionalText(fd, "currency"),
    });
    return done(`أُنشئ «${a.name}» برمز ${a.code}${a.currency ? ` بعملة ${a.currency}` : ""}`);
  } catch (error) {
    return toErrorState(error);
  }
}

export async function cashTransferAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("accounting", "manager");
    const e = await postCashTransfer(ctx.db, ctx.tenant.id, {
      date: optionalText(fd, "date"),
      fromAccountId: text(fd, "fromAccountId"),
      toAccountId: text(fd, "toAccountId"),
      fromAmount: text(fd, "fromAmount"),
      toAmount: optionalText(fd, "toAmount"),
      memo: optionalText(fd, "memo"),
    });
    return done(`رُحّل التحويل (قيد ${e.number})`);
  } catch (error) {
    return toErrorState(error);
  }
}

/** جرد الصندوق: يطابق الدفتر مع الدرج، والفرق سند زيادة أو عجز. */
export async function countCashAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("accounting", "manager");
    const r = await countCash(ctx.db, ctx.tenant.id, {
      cashAccountId: text(fd, "cashAccountId"),
      counted: text(fd, "counted"),
      expected: optionalText(fd, "expected"),
      idempotencyKey: optionalText(fd, "idempotencyKey"),
    });
    if (!r.voucher) return done(`${r.name}: الدرج مطابق للدفتر تماماً`);
    const amount = Math.abs(Number(r.difference)).toLocaleString("en-US");
    return done(`${r.name}: ${Number(r.difference) > 0 ? "زيادة" : "عجز"} ${amount}، قُيّد بالسند ${r.voucher.displayNumber}`);
  } catch (error) {
    return toErrorState(error);
  }
}

export async function revalueCurrencyAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("accounting", "manager");
    const r = await revalueCurrency(ctx.db, ctx.tenant.id, { currency: text(fd, "currency"), rate: text(fd, "rate"), date: optionalText(fd, "date") });
    return done(r.entry ? `أُعيد تقييم ${r.currency} بسعر ${r.rate} (قيد ${r.entry.number} بمبلغ ${r.entry.total})` : `قيم صناديق ${r.currency} مطابقة لسعر ${r.rate}؛ سُجّل السعر`);
  } catch (error) {
    return toErrorState(error);
  }
}

// ═══════════════ الشيكات ═══════════════

export async function registerChequeAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("accounting", "manager");
    const c = await registerCheque(ctx.db, ctx.tenant.id, {
      direction: text(fd, "direction") === "out" ? "out" : "in",
      chequeNumber: text(fd, "chequeNumber"),
      bankName: optionalText(fd, "bankName"),
      partyId: text(fd, "partyId"),
      amount: text(fd, "amount"),
      issueDate: optionalText(fd, "issueDate"),
      dueDate: text(fd, "dueDate"),
      memo: optionalText(fd, "memo"),
      idempotencyKey: optionalText(fd, "idempotencyKey"),
    });
    return done(`سُجّل الشيك ${c.displayNumber}`);
  } catch (error) {
    return toErrorState(error);
  }
}

export async function chequeActionAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("accounting", "manager");
    const c = await applyChequeAction(ctx.db, ctx.tenant.id, text(fd, "chequeId"), text(fd, "action") as ChequeAction, {
      date: optionalText(fd, "date"),
      bankAccountId: optionalText(fd, "bankAccountId"),
      partyId: optionalText(fd, "partyId"),
    });
    return done(`الشيك ${c.displayNumber}: تم`);
  } catch (error) {
    return toErrorState(error);
  }
}

// ═══════════════ التقسيط ═══════════════

export async function createInstallmentPlanAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("accounting", "manager");
    const custom = optionalText(fd, "amounts");
    const plan = await createInstallmentPlan(
      ctx.db,
      ctx.tenant.id,
      {
        invoiceId: text(fd, "invoiceId"),
        count: custom ? undefined : Number(text(fd, "count")),
        firstDue: text(fd, "firstDue"),
        frequency: text(fd, "frequency") === "week" ? "week" : "month",
        notes: optionalText(fd, "notes"),
        amounts: custom ? custom.split(/[\s,،]+/).filter(Boolean) : undefined,
      },
      storeToday(),
    );
    return done(`قُسّمت الفاتورة ${plan.invoiceNumber} إلى ${plan.installments.length} أقساط`);
  } catch (error) {
    return toErrorState(error);
  }
}

export async function cancelInstallmentPlanAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("accounting", "manager");
    await cancelInstallmentPlan(ctx.db, ctx.tenant.id, text(fd, "planId"));
    return done("أُلغيت خطة التقسيط؛ يمكنك إعادة الجدولة");
  } catch (error) {
    return toErrorState(error);
  }
}

// ═══════════════ عروض الأسعار ═══════════════

export async function saveQuoteAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  let id: string;
  try {
    const ctx = await requireFeature("accounting", "manager");
    const lines = rows(fd, "variantId", "quantity", "unitPrice", "discount", "taxRuleId");
    if (lines.length === 0) return fail("أضف صنفاً واحداً على الأقل");
    const q = await saveQuote(ctx.db, ctx.tenant.id, {
      id: optionalText(fd, "id"),
      date: optionalText(fd, "date"),
      validUntil: optionalText(fd, "validUntil"),
      partyId: optionalText(fd, "partyId"),
      customerName: optionalText(fd, "customerName"),
      customerPhone: optionalText(fd, "customerPhone"),
      locationId: optionalText(fd, "locationId"),
      discount: optionalText(fd, "discount"),
      notes: optionalText(fd, "notes"),
      lines: lines.map((l) => ({ variantId: l.variantId ?? "", quantity: l.quantity ?? "", unitPrice: l.unitPrice ?? "0", discount: blank(l.discount), taxRuleId: blank(l.taxRuleId) })),
    });
    id = q.id;
    revalidatePath("/accounting", "layout");
  } catch (error) {
    return toErrorState(error);
  }
  redirect(`/accounting/quotes/${id}`);
}

export async function setQuoteStatusAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("accounting", "manager");
    const status = text(fd, "status");
    if (status !== "draft" && status !== "sent" && status !== "cancelled") return fail("حالة غير معروفة");
    await setQuoteStatus(ctx.db, ctx.tenant.id, text(fd, "id"), status);
    return done("تم");
  } catch (error) {
    return toErrorState(error);
  }
}

export async function convertQuoteAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  let invoiceId: string;
  try {
    const ctx = await requireFeature("accounting", "manager");
    invoiceId = await convertQuote(ctx.db, ctx.tenant.id, text(fd, "id"), {
      date: optionalText(fd, "date"),
      paymentMode: text(fd, "paymentMode") === "credit" ? "credit" : "cash",
      cashAccountId: optionalText(fd, "cashAccountId"),
      locationId: optionalText(fd, "locationId"),
      partyId: optionalText(fd, "partyId"),
    });
    revalidatePath("/accounting", "layout");
    revalidatePath("/stock");
  } catch (error) {
    return toErrorState(error);
  }
  redirect(`/accounting/invoices/${invoiceId}`);
}

// ═══════════════ الإقفال السنوي (المالك) ═══════════════

export async function closeFiscalYearAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("accounting", "owner");
    const yearEnd = text(fd, "yearEnd");
    await closeFiscalYear(ctx.db, ctx.tenant.id, yearEnd, text(fd, "lock") !== "0");
    return done(`أُقفلت السنة المالية المنتهية في ${yearEnd} ورُحّل صافيها إلى الأرباح المحتجزة`);
  } catch (error) {
    return toErrorState(error);
  }
}

export async function reopenFiscalYearAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("accounting", "owner");
    const yearEnd = text(fd, "yearEnd");
    await reopenFiscalYear(ctx.db, ctx.tenant.id, yearEnd);
    return done(`أُلغي إقفال السنة المنتهية في ${yearEnd}`);
  } catch (error) {
    return toErrorState(error);
  }
}

// ═══════════════ المساعد الصوتي والبحث الشامل ═══════════════

export interface AssistantResponse {
  ok: boolean;
  result?: import("@/core/services/assistant").AssistantResult;
  /** سعر الدولار الأخير (للحاسبة الصوتية). */
  usdRate?: number | null;
  currency?: string;
}

/** بحث المساعد: الأصناف لكل عضو؛ الأرصدة والمبيعات والفواتير للمدير فأعلى حين تكون المحاسبة مفتوحة. */
export async function assistantSearchAction(query: string): Promise<AssistantResponse> {
  try {
    const ctx = await requireStoreForAssistant();
    const features = await getFeatures();
    const accounting = features.has("accounting") && (ctx.role === "owner" || ctx.role === "manager");
    const settings = await getAccountingSettings(ctx.db, ctx.tenant.id).catch(() => null);
    const [result, rates] = await Promise.all([
      assistantQuery(ctx.db, ctx.tenant.id, String(query ?? ""), {
        accounting,
        day: storeToday(settings?.timezone),
        currency: settings?.baseCurrency ?? "",
      }),
      features.has("accounting") ? latestRates(ctx.db, ctx.tenant.id).catch(() => ({}) as Record<string, string>) : Promise.resolve({} as Record<string, string>),
    ]);
    return { ok: true, result, usdRate: rates.USD ? Number(rates.USD) : null, currency: settings?.baseCurrency };
  } catch (error) {
    unstable_rethrow(error);
    return { ok: false };
  }
}
