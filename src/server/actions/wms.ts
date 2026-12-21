"use server";
// إجراءات منظومة المستودعات. كل إجراء: متجر نشط + دور كافٍ + ميزة مفعّلة، ثم الخدمة (RLS + القيد المزدوج).
import { revalidatePath } from "next/cache";
import { isFeatureId } from "@/core/features";
import { listAuditEvents, type AuditEvent } from "@/core/services/analytics";
import {
  createItemHold,
  createReservation,
  releaseItemHold,
  releaseReservation,
  setLocationCapacity,
  setLocationHold,
} from "@/core/services/controls";
import { adminSetFeature } from "@/core/services/features";
import {
  closeReceivingOrder,
  createReceivingOrder,
  createRma,
  processRmaLine,
  receiveAgainstOrder,
  type Disposition,
} from "@/core/services/inbound";
import {
  closeCycleCount,
  confirmPickLine,
  createCycleCount,
  createPickList,
  receiveTransfer,
  shipTransfer,
  submitCountLine,
  type PickPolicy,
} from "@/core/services/operations";
import type { ActionState } from "@/lib/action-state";
import { fail, ok, optionalText, text, toErrorState } from "../action-utils";
import { isPlatformAdmin, requireFeature, requireUser } from "../auth/session";
import { getRuntime } from "../db";

/** سطور متعددة من نموذج: حقول بنفس الاسم مكررة؛ السطور الفارغة تُتجاهل. */
function lines(fd: FormData, ...names: string[]): Record<string, string>[] {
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

function done(paths: readonly string[], message: string): ActionState {
  for (const p of paths) revalidatePath(p);
  return ok(message);
}

// ═══════════════ الوارد ═══════════════

export async function createReceivingOrderAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("inbound", "manager");
    const rows = lines(fd, "variantId", "quantity");
    if (rows.length === 0) return fail("أضف صنفاً واحداً على الأقل");
    const { id } = await createReceivingOrder(ctx.db, ctx.tenant.id, {
      reference: text(fd, "reference"),
      supplier: optionalText(fd, "supplier"),
      expectedOn: optionalText(fd, "expectedOn"),
      lines: rows.map((r) => ({ variantId: r.variantId as string, expectedQty: r.quantity || "0" })),
    });
    revalidatePath("/inbound");
    return ok(`أُنشئ أمر الاستلام — افتحه: ${id.slice(0, 8)}`);
  } catch (e) {
    return toErrorState(e);
  }
}

export async function receiveLineAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("inbound");
    await receiveAgainstOrder(ctx.db, ctx.tenant.id, {
      orderId: text(fd, "orderId"),
      variantId: text(fd, "variantId"),
      locationId: text(fd, "locationId"),
      quantity: text(fd, "quantity"),
      lotCode: optionalText(fd, "lotCode"),
      serialNumber: optionalText(fd, "serialNumber"),
      expiresOn: optionalText(fd, "expiresOn"),
      idempotencyKey: optionalText(fd, "idempotencyKey"),
      actor: ctx.user.name,
    });
    return done(["/inbound", "/stock"], "تم الاستلام وتسجيل الحركة");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function closeReceivingAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("inbound", "manager");
    const order = await closeReceivingOrder(ctx.db, ctx.tenant.id, text(fd, "orderId"));
    const short = order.lines.filter((l) => l.variance < 0).length;
    return done(["/inbound"], short ? `أُغلق الأمر مع ${short} سطر ناقص` : "أُغلق الأمر مطابقاً");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function createRmaAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("returns");
    const rows = lines(fd, "variantId", "quantity");
    if (rows.length === 0) return fail("أضف صنفاً واحداً على الأقل");
    await createRma(ctx.db, ctx.tenant.id, {
      reference: text(fd, "reference"),
      customer: optionalText(fd, "customer"),
      reason: optionalText(fd, "reason"),
      lines: rows.map((r) => ({ variantId: r.variantId as string, quantity: r.quantity || "0" })),
    });
    return done(["/returns"], "سُجّل المرتجع — افرز سطوره الآن");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function processRmaLineAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("returns");
    const disposition = text(fd, "disposition") as Disposition;
    if (!["restock", "quarantine", "scrap"].includes(disposition)) return fail("اختر نوع الفرز");
    await processRmaLine(ctx.db, ctx.tenant.id, {
      lineId: text(fd, "lineId"),
      disposition,
      locationId: optionalText(fd, "locationId"),
      actor: ctx.user.name,
    });
    return done(["/returns", "/stock", "/controls"], "تم الفرز وتسجيل حركة المرتجع");
  } catch (e) {
    return toErrorState(e);
  }
}

// ═══════════════ الحجر والسعة ═══════════════

export async function setLocationHoldAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("quarantine", "manager");
    const onHold = text(fd, "onHold") === "true";
    await setLocationHold(ctx.db, ctx.tenant.id, text(fd, "locationId"), { onHold, reason: optionalText(fd, "reason") });
    return done(["/controls", "/locations"], onHold ? "وُضع الموقع تحت الحجر" : "رُفع الحجر عن الموقع");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function createItemHoldAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("quarantine", "manager");
    await createItemHold(ctx.db, ctx.tenant.id, {
      variantId: text(fd, "variantId"),
      lotCode: optionalText(fd, "lotCode"),
      locationId: optionalText(fd, "locationId"),
      reason: text(fd, "reason"),
    });
    return done(["/controls", "/reservations"], "وُضع الصنف/الدفعة تحت الحجر");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function releaseItemHoldAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("quarantine", "manager");
    await releaseItemHold(ctx.db, ctx.tenant.id, text(fd, "holdId"));
    return done(["/controls", "/reservations"], "رُفع الحجر");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function setCapacityAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("capacity", "manager");
    await setLocationCapacity(ctx.db, ctx.tenant.id, text(fd, "locationId"), optionalText(fd, "capacity") ?? null);
    return done(["/controls"], "حُفظت السعة");
  } catch (e) {
    return toErrorState(e);
  }
}

// ═══════════════ الحجوزات ═══════════════

export async function createReservationAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("reservations");
    await createReservation(ctx.db, ctx.tenant.id, {
      variantId: text(fd, "variantId"),
      quantity: text(fd, "quantity"),
      orderRef: text(fd, "orderRef"),
      customer: optionalText(fd, "customer"),
    });
    return done(["/reservations"], "تم الحجز");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function releaseReservationAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("reservations");
    await releaseReservation(ctx.db, ctx.tenant.id, text(fd, "reservationId"));
    return done(["/reservations"], "أُلغي الحجز");
  } catch (e) {
    return toErrorState(e);
  }
}

// ═══════════════ التحويل بين المستودعات ═══════════════

export async function shipTransferAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("transfers");
    const rows = lines(fd, "variantId", "fromLocationId", "quantity", "lotCode");
    if (rows.length === 0) return fail("أضف صنفاً واحداً على الأقل");
    await shipTransfer(ctx.db, ctx.tenant.id, {
      reference: text(fd, "reference"),
      toLocationId: text(fd, "toLocationId"),
      lines: rows.map((r) => ({
        variantId: r.variantId as string,
        fromLocationId: r.fromLocationId as string,
        quantity: r.quantity || "0",
        lotCode: r.lotCode || undefined,
      })),
      actor: ctx.user.name,
    });
    return done(["/transfers", "/stock"], "أُرسلت الشحنة — هي الآن «في الطريق»");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function receiveTransferAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("transfers");
    await receiveTransfer(ctx.db, ctx.tenant.id, text(fd, "shipmentId"), ctx.user.name);
    return done(["/transfers", "/stock"], "تم استلام الشحنة في الوجهة");
  } catch (e) {
    return toErrorState(e);
  }
}

// ═══════════════ التجهيز ═══════════════

export async function createPickListAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("picking");
    const rows = lines(fd, "variantId", "quantity");
    if (rows.length === 0) return fail("أضف صنفاً واحداً على الأقل");
    const policy = (text(fd, "policy") === "fifo" ? "fifo" : "fefo") as PickPolicy;
    await createPickList(ctx.db, ctx.tenant.id, {
      reference: text(fd, "reference"),
      orderRef: text(fd, "orderRef"),
      policy,
      lines: rows.map((r) => ({ variantId: r.variantId as string, quantity: r.quantity || "0" })),
    });
    return done(["/picking"], "أُنشئت قائمة التجهيز بمسار مرتب");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function confirmPickAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("picking");
    const { completed } = await confirmPickLine(ctx.db, ctx.tenant.id, text(fd, "lineId"), ctx.user.name);
    return done(["/picking", "/stock", "/reservations"], completed ? "اكتمل تجهيز الطلب" : "تم السحب");
  } catch (e) {
    return toErrorState(e);
  }
}

// ═══════════════ الجرد الدوري ═══════════════

export async function createCycleCountAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("cycle_counts", "manager");
    const { lines: n } = await createCycleCount(ctx.db, ctx.tenant.id, {
      reference: text(fd, "reference"),
      locationId: optionalText(fd, "locationId"),
      category: optionalText(fd, "category"),
      scheduledOn: optionalText(fd, "scheduledOn"),
    });
    return done(["/counts"], `أُنشئ الجرد بـ ${n} بطاقة`);
  } catch (e) {
    return toErrorState(e);
  }
}

export async function submitCountAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("cycle_counts");
    await submitCountLine(ctx.db, ctx.tenant.id, text(fd, "lineId"), text(fd, "counted"));
    return done(["/counts"], "سُجّل العدد");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function closeCycleCountAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("cycle_counts", "manager");
    const r = await closeCycleCount(ctx.db, ctx.tenant.id, text(fd, "countId"), ctx.user.name);
    return done(["/counts", "/stock"], `أُغلق الجرد: ${r.counted} معدود، ${r.adjusted} تسوية، صافي الفرق ${r.netVariance}`);
  } catch (e) {
    return toErrorState(e);
  }
}

// ═══════════════ سجل التدقيق (استطلاع حي) ═══════════════

export async function fetchAuditAction(sinceIso: string | null): Promise<AuditEvent[]> {
  const ctx = await requireFeature("audit_log", "manager");
  const since = sinceIso ? new Date(sinceIso) : undefined;
  return listAuditEvents(ctx.db, ctx.tenant.id, { limit: 100, since: since && !Number.isNaN(since.getTime()) ? since : undefined });
}

// ═══════════════ مالك المنصة ═══════════════

export async function setTenantFeatureAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const session = await requireUser();
    if (!(await isPlatformAdmin())) return fail("هذه اللوحة لمالك المنصة فقط");
    const feature = text(fd, "feature");
    if (!isFeatureId(feature)) return fail("ميزة غير معروفة");
    const { admin } = await getRuntime();
    if (!admin) return fail("اتصال الإدارة غير مهيأ (MIGRATION_DATABASE_URL)");
    const enabled = text(fd, "enabled") === "true";
    const tenantId = text(fd, "tenantId");
    await adminSetFeature(admin, tenantId, feature, enabled, { email: session.user.email });
    revalidatePath("/admin");
    revalidatePath(`/admin/tenants/${tenantId}`);
    return ok(enabled ? "فُعّلت الميزة" : "قُفلت الميزة");
  } catch (e) {
    return toErrorState(e);
  }
}
