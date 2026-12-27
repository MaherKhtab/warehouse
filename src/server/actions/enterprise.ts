"use server";
// إجراءات العمليات المؤسسية. كل إجراء: متجر نشط + دور كافٍ + ميزة مفعّلة، ثم الخدمة (RLS + القيد المزدوج).
// إعدادات الهيكل (شركات النقل، الأرصفة، القواعد، المفاتيح، الفوترة) للمدير؛ التشغيل اليومي لأي عضو.
import { count } from "@/lib/arabic";
import { revalidatePath } from "next/cache";
import { assignTemplateToClient, createClient, issueStatement, setBillingRates } from "@/core/services/billing3pl";
import {
  createApiKey,
  createWebhook,
  dispatchWebhooks,
  importAsn,
  parseAsn,
  revokeApiKey,
  setWebhookActive,
} from "@/core/services/integrations";
import { addUom, createLpn, moveLpn, type LpnType } from "@/core/services/lpn";
import { confirmPickLine } from "@/core/services/operations";
import {
  createCarrier,
  createOutboundShipment,
  createWave,
  dispatchShipment,
  openPackage,
  packItem,
  sealPackage,
  type WaveStrategy,
} from "@/core/services/outbound";
import {
  cancelTask,
  completeTask,
  createTask,
  generateReplenishmentTasks,
  scheduleSlottingMove,
  setReplenishmentRule,
  startTask,
} from "@/core/services/tasks";
import { advanceAppointment, createDockDoor, crossDock, scheduleAppointment, type AppointmentStatus, type DockDirection } from "@/core/services/yard";
import { withTenant } from "@/core/db/tenant-context";
import { zonedToUtc } from "@/core/time";
import type { ActionState } from "@/lib/action-state";
import { fail, ok, optionalText, text, toErrorState } from "../action-utils";
import { requireFeature } from "../auth/session";

function done(paths: readonly string[], message: string): ActionState {
  for (const p of paths) revalidatePath(p);
  return ok(message);
}

const oneOf = <T extends string>(v: string, allowed: readonly T[], fallback: T): T => ((allowed as readonly string[]).includes(v) ? (v as T) : fallback);

// ═══════════════ الموجات ═══════════════

export async function createWaveAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("waves", "manager");
    const orderRefs = fd.getAll("orderRef").filter((v): v is string => typeof v === "string" && v.trim() !== "");
    if (orderRefs.length === 0) return fail("اختر طلباً واحداً على الأقل");
    const r = await createWave(ctx.db, ctx.tenant.id, {
      reference: text(fd, "reference"),
      strategy: oneOf<WaveStrategy>(text(fd, "strategy"), ["wave", "batch", "zone"], "batch"),
      policy: text(fd, "policy") === "fifo" ? "fifo" : "fefo",
      orderRefs,
    });
    return done(["/waves", "/picking"], `أُطلقت الموجة: ${r.pickLists} طلبات في مسار واحد`);
  } catch (e) {
    return toErrorState(e);
  }
}

export async function confirmWaveStopAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("waves");
    const r = await confirmPickLine(ctx.db, ctx.tenant.id, text(fd, "lineId"), ctx.user.name);
    return done(["/waves", "/picking", "/packing"], r.completed ? "اكتمل طلب في الموجة ✓" : "سُحب ✓");
  } catch (e) {
    return toErrorState(e);
  }
}

// ═══════════════ التغليف ═══════════════

export async function openPackageAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("packing");
    const r = await openPackage(ctx.db, ctx.tenant.id, { orderRef: text(fd, "orderRef"), carton: optionalText(fd, "carton") });
    return done(["/packing"], `فُتحت كرتونة SSCC ${r.sscc}`);
  } catch (e) {
    return toErrorState(e);
  }
}

export async function packItemAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("packing");
    await packItem(ctx.db, ctx.tenant.id, {
      packageId: text(fd, "packageId"),
      variantId: text(fd, "variantId"),
      quantity: text(fd, "quantity") || "1",
    });
    return done(["/packing"], "غُلِّف ✓");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function sealPackageAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("packing");
    await sealPackage(ctx.db, ctx.tenant.id, {
      packageId: text(fd, "packageId"),
      weightKg: text(fd, "weightKg"),
      lengthCm: optionalText(fd, "lengthCm"),
      widthCm: optionalText(fd, "widthCm"),
      heightCm: optionalText(fd, "heightCm"),
    });
    return done(["/packing", "/shipping"], "أُغلقت الكرتونة وجاهزة للشحن");
  } catch (e) {
    return toErrorState(e);
  }
}

// ═══════════════ الشحن ═══════════════

export async function createCarrierAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("shipping", "manager");
    await createCarrier(ctx.db, ctx.tenant.id, {
      code: text(fd, "code"),
      name: text(fd, "name"),
      baseRate: text(fd, "baseRate") || "0",
      perKg: text(fd, "perKg") || "0",
      volumetricDivisor: Number(text(fd, "divisor")) || 5000,
      transitDays: Number(text(fd, "transitDays")) || 2,
      trackingUrl: optionalText(fd, "trackingUrl"),
    });
    return done(["/shipping"], "أُضيفت شركة النقل");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function createShipmentAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("shipping");
    const r = await createOutboundShipment(ctx.db, ctx.tenant.id, {
      orderRef: text(fd, "orderRef"),
      carrierId: text(fd, "carrierId"),
      shipTo: { name: text(fd, "name"), city: optionalText(fd, "city"), address: optionalText(fd, "address"), phone: optionalText(fd, "phone") },
    });
    return done(["/shipping", "/packing"], `البوليصة ${r.reference} · تتبع ${r.trackingNumber} · ${r.price}`);
  } catch (e) {
    return toErrorState(e);
  }
}

export async function dispatchShipmentAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("shipping");
    await dispatchShipment(ctx.db, ctx.tenant.id, text(fd, "shipmentId"));
    return done(["/shipping", "/tower"], "غادرت الشحنة الرصيف ✓");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function setGs1PrefixAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("packing", "owner");
    const prefix = text(fd, "prefix");
    if (!/^\d{6,10}$/.test(prefix)) return fail("بادئة GS1 من 6 إلى 10 أرقام (من GS1 بلدك)");
    await withTenant(ctx.db, ctx.tenant.id, (tx) =>
      tx.query(`UPDATE tenants SET settings = coalesce(settings, '{}'::jsonb) || jsonb_build_object('gs1_prefix', $2::text) WHERE id = $1`, [ctx.tenant.id, prefix]),
    );
    return done(["/shipping", "/packing", "/lpn"], "حُفظت بادئة GS1 — أرقام SSCC الجديدة تستخدمها");
  } catch (e) {
    return toErrorState(e);
  }
}

// ═══════════════ الطبليات ووحدات القياس ═══════════════

export async function createLpnAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("lpn");
    const r = await createLpn(ctx.db, ctx.tenant.id, {
      parentLocationId: text(fd, "parentLocationId"),
      type: oneOf<LpnType>(text(fd, "type"), ["pallet", "carton"], "pallet"),
    });
    return done(["/lpn", "/locations"], `أُنشئت الحاوية ${r.code}`);
  } catch (e) {
    return toErrorState(e);
  }
}

export async function moveLpnAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("lpn");
    const r = await moveLpn(ctx.db, ctx.tenant.id, text(fd, "lpnId"), text(fd, "toLocationId"));
    return done(["/lpn", "/stock"], `نُقلت الطبلية كاملة إلى ${r.path.split("/").slice(0, -1).join("/")}`);
  } catch (e) {
    return toErrorState(e);
  }
}

export async function addUomAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("uom", "manager");
    await addUom(ctx.db, ctx.tenant.id, {
      variantId: text(fd, "variantId"),
      uom: text(fd, "uom"),
      label: text(fd, "label"),
      factor: text(fd, "factor"),
      barcode: optionalText(fd, "barcode"),
    });
    return done(["/lpn", "/floor"], "أُضيفت وحدة القياس");
  } catch (e) {
    return toErrorState(e);
  }
}

// ═══════════════ المهام، التعبئة، والتحسين ═══════════════

export async function setReplenishmentRuleAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("replenishment", "manager");
    await setReplenishmentRule(ctx.db, ctx.tenant.id, {
      variantId: text(fd, "variantId"),
      pickLocationId: text(fd, "locationId"),
      minQty: text(fd, "minQty"),
      maxQty: text(fd, "maxQty"),
    });
    return done(["/tasks"], "حُفظت قاعدة التعبئة");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function generateReplenishmentAction(): Promise<ActionState> {
  try {
    const ctx = await requireFeature("replenishment");
    const r = await generateReplenishmentTasks(ctx.db, ctx.tenant.id);
    return done(["/tasks", "/tower"], r.created ? `مهام تعبئة جديدة: ${r.created}` : "كل رفوف التجهيز فوق حدها الأدنى");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function createMoveTaskAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("labor", "manager");
    await createTask(ctx.db, ctx.tenant.id, {
      kind: oneOf(text(fd, "kind"), ["putaway", "move", "count"] as const, "move"),
      priority: Math.min(9, Math.max(1, Number(text(fd, "priority")) || 5)),
      variantId: optionalText(fd, "variantId"),
      fromLocationId: optionalText(fd, "fromLocationId"),
      toLocationId: optionalText(fd, "toLocationId"),
      quantity: optionalText(fd, "quantity"),
      note: optionalText(fd, "note"),
    });
    return done(["/tasks"], "أُضيفت المهمة إلى الطابور");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function startTaskAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("labor");
    await startTask(ctx.db, ctx.tenant.id, text(fd, "taskId"), ctx.user.id);
    return done(["/tasks"], "بدأت المهمة");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function completeTaskAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("labor");
    await completeTask(ctx.db, ctx.tenant.id, text(fd, "taskId"), ctx.user.id);
    return done(["/tasks", "/stock", "/tower"], "أُنجزت المهمة ✓");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function cancelTaskAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("labor", "manager");
    await cancelTask(ctx.db, ctx.tenant.id, text(fd, "taskId"));
    return done(["/tasks"], "أُلغيت المهمة");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function scheduleSlottingAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("slotting", "manager");
    await scheduleSlottingMove(ctx.db, ctx.tenant.id, {
      variantId: text(fd, "variantId"),
      fromLocationId: text(fd, "fromLocationId"),
      toLocationId: text(fd, "toLocationId"),
      quantity: Number(text(fd, "quantity")),
      lotCode: optionalText(fd, "lotCode") ?? null,
    });
    return done(["/slotting", "/tasks"], "أُضيفت مهمة النقل إلى طابور العمال");
  } catch (e) {
    return toErrorState(e);
  }
}

// ═══════════════ الأرصفة والعبور المباشر ═══════════════

export async function createDockDoorAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("dock", "manager");
    await createDockDoor(ctx.db, ctx.tenant.id, {
      code: text(fd, "code"),
      name: text(fd, "name"),
      direction: oneOf<DockDirection>(text(fd, "direction"), ["inbound", "outbound", "both"], "both"),
    });
    return done(["/yard"], "أُضيف الرصيف");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function scheduleAppointmentAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("dock");
    // الوقت يُدخل بتوقيت المستودع (APP_TIMEZONE) كما تعرضه لوحة الأرصفة
    const startsAt = zonedToUtc(text(fd, "startsAt"));
    if (!startsAt) return fail("حدد تاريخ الموعد ووقته");
    await scheduleAppointment(ctx.db, ctx.tenant.id, {
      reference: text(fd, "reference"),
      doorId: text(fd, "doorId"),
      direction: text(fd, "direction") === "outbound" ? "outbound" : "inbound",
      startsAt,
      durationMinutes: Number(text(fd, "duration")) || 60,
      carrier: optionalText(fd, "carrier"),
      vehicle: optionalText(fd, "vehicle"),
      receivingOrderId: optionalText(fd, "receivingOrderId"),
    });
    return done(["/yard", "/tower"], "حُجز الموعد على الرصيف");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function advanceAppointmentAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("dock");
    const status = oneOf<AppointmentStatus>(text(fd, "status"), ["arrived", "at_door", "completed", "no_show"], "arrived");
    await advanceAppointment(ctx.db, ctx.tenant.id, text(fd, "id"), status);
    return done(["/yard", "/tower"], "حُدّثت حالة الشاحنة");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function crossDockAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("cross_dock");
    await crossDock(ctx.db, ctx.tenant.id, {
      receivingOrderId: text(fd, "receivingOrderId"),
      variantId: text(fd, "variantId"),
      orderRef: text(fd, "orderRef"),
      quantity: text(fd, "quantity"),
      stagingLocationId: text(fd, "stagingLocationId"),
      lotCode: optionalText(fd, "lotCode"),
      expiresOn: optionalText(fd, "expiresOn"),
      actor: ctx.user.name,
    });
    return done(["/yard", "/inbound", "/reservations"], "عبرت البضاعة مباشرة إلى الطلب دون تخزين ✓");
  } catch (e) {
    return toErrorState(e);
  }
}

// ═══════════════ التكامل ═══════════════

export async function createApiKeyAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("api", "owner");
    const r = await createApiKey(ctx.db, ctx.tenant.id, { name: text(fd, "name"), canWrite: text(fd, "canWrite") === "on" });
    revalidatePath("/integrations");
    return ok(`انسخ المفتاح الآن — لن يظهر مرة أخرى: ${r.key}`);
  } catch (e) {
    return toErrorState(e);
  }
}

export async function revokeApiKeyAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("api", "owner");
    await revokeApiKey(ctx.db, ctx.tenant.id, text(fd, "id"));
    return done(["/integrations"], "أُلغي المفتاح فوراً");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function createWebhookAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("api", "owner");
    const events = fd.getAll("events").filter((v): v is string => typeof v === "string");
    const r = await createWebhook(ctx.db, ctx.tenant.id, { url: text(fd, "url"), events });
    revalidatePath("/integrations");
    return ok(`سر التوقيع (يظهر مرة واحدة): ${r.secret}`);
  } catch (e) {
    return toErrorState(e);
  }
}

export async function toggleWebhookAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("api", "owner");
    await setWebhookActive(ctx.db, ctx.tenant.id, text(fd, "id"), text(fd, "active") === "true");
    return done(["/integrations"], "حُدّث العنوان");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function dispatchWebhooksAction(): Promise<ActionState> {
  try {
    const ctx = await requireFeature("api", "manager");
    const r = await dispatchWebhooks(ctx.db, ctx.tenant.id, fetch);
    return done(["/integrations"], `أُرسل ${r.delivered} · تعذر ${r.failed}`);
  } catch (e) {
    return toErrorState(e);
  }
}

export async function importAsnAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("api", "manager");
    const asn = parseAsn(text(fd, "document"), { reference: optionalText(fd, "reference"), supplier: optionalText(fd, "supplier") });
    const r = await importAsn(ctx.db, ctx.tenant.id, asn);
    return done(["/inbound", "/integrations"], `أصبح الإشعار ${asn.reference} أمر استلام فيه ${count(r.lines, "item")}`);
  } catch (e) {
    return toErrorState(e);
  }
}

// ═══════════════ فوترة 3PL ═══════════════

export async function createClientAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("billing", "manager");
    const { id } = await createClient(ctx.db, ctx.tenant.id, { code: text(fd, "code"), name: text(fd, "name") });
    await setBillingRates(ctx.db, ctx.tenant.id, id, {
      storageUnitDay: text(fd, "storageUnitDay") || "0",
      perReceiptLine: text(fd, "perReceiptLine") || "0",
      perPickLine: text(fd, "perPickLine") || "0",
      perPackage: text(fd, "perPackage") || "0",
      currency: optionalText(fd, "currency"),
    });
    return done(["/billing"], "أُضيف العميل وأسعاره");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function setRatesAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("billing", "manager");
    await setBillingRates(ctx.db, ctx.tenant.id, text(fd, "clientId"), {
      storageUnitDay: text(fd, "storageUnitDay") || "0",
      perReceiptLine: text(fd, "perReceiptLine") || "0",
      perPickLine: text(fd, "perPickLine") || "0",
      perPackage: text(fd, "perPackage") || "0",
      currency: optionalText(fd, "currency"),
    });
    return done(["/billing"], "حُدّثت الأسعار");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function assignClientAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("billing", "manager");
    await assignTemplateToClient(ctx.db, ctx.tenant.id, text(fd, "templateId"), optionalText(fd, "clientId") ?? null);
    return done(["/billing"], "رُبط المنتج بالعميل");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function issueStatementAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireFeature("billing", "manager");
    const r = await issueStatement(ctx.db, ctx.tenant.id, text(fd, "clientId"), text(fd, "from"), text(fd, "to"));
    return done(["/billing"], `صدر الكشف بإجمالي ${r.total}`);
  } catch (e) {
    return toErrorState(e);
  }
}
