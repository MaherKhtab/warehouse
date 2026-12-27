// سجل التدقيق بلغة صاحب المحل: اسم كل نوع سجل، وحالته، ووصف قصير لما حدث. لا اسم جدول ولا حالة إنجليزية تصل إلى الزبون.
// وحدة نقية؛ يحرسها test/audit-text.test.ts: كل جدول مدقَّق في الترحيلات له اسم هنا، وكل حالة لها ترجمة.
import { TERMS } from "./edition";
import { count } from "../lib/arabic";

export interface AuditLike {
  readonly entity: string;
  readonly action: "insert" | "update" | "delete";
  readonly summary: Readonly<Record<string, unknown>>;
  /** اسم الصنف المقصود، إن كان السجل يخص صنفاً. */
  readonly item?: string | null;
}

export const AUDIT_ENTITIES: Readonly<Record<string, string>> = {
  stock_movements: "حركة مخزون",
  stock_locations: "موقع",
  product_variants: "صنف",
  stock_holds: "حجر صنف",
  reservations: "حجز",
  receiving_orders: "أمر استلام",
  rma_orders: "مرتجع",
  rma_lines: "سطر مرتجع",
  shipments: `تحويل بين ${TERMS.theSites}`,
  pick_lists: "قائمة تجهيز",
  pick_lines: "سطر تجهيز",
  pick_waves: "موجة تجهيز",
  cycle_counts: "جرد دوري",
  memberships: "عضو في الفريق",
  tenant_features: "ميزة",
  carriers: "شركة نقل",
  outbound_shipments: "شحنة صادرة",
  packages: "كرتونة",
  variant_uoms: "وحدة قياس",
  replenishment_rules: "قاعدة إعادة تعبئة",
  warehouse_tasks: "مهمة",
  dock_doors: "رصيف",
  dock_appointments: "موعد شاحنة",
  clients: "عميل تخزين",
  billing_rates: "أسعار عميل",
  billing_statements: "كشف فوترة",
  webhook_endpoints: "عنوان إشعارات",
  api_keys: "مفتاح ربط",
  acc_settings: "إعدادات المحاسبة",
  acc_accounts: "حساب",
  acc_periods: "فترة محاسبية",
  acc_parties: "عميل أو مورد",
  acc_tax_rules: "ضريبة",
  acc_invoices: "فاتورة",
  acc_vouchers: "سند",
  acc_cheques: "شيك",
  acc_installment_plans: "خطة أقساط",
  acc_quotes: "عرض سعر",
};

export const AUDIT_STATUS: Readonly<Record<string, string>> = {
  open: "مفتوح",
  closed: "مغلق",
  active: "نشط",
  released: "أُلغي",
  fulfilled: "سُلّم",
  picked: "اكتمل سحبه",
  sealed: "أُغلقت",
  shipped: "شُحنت",
  draft: "مسودة",
  labelled: "صدرت بوليصتها",
  dispatched: "غادرت",
  scheduled: "محجوز",
  arrived: "وصلت الشاحنة",
  at_door: "على الرصيف",
  completed: "اكتمل",
  no_show: "لم تحضر",
  in_progress: "قيد التنفيذ",
  done: "أُنجزت",
  cancelled: "أُلغي",
  in_transit: "في الطريق",
  received: "استُلمت",
  archived: "موقوف",
  sent: "أُرسل",
  accepted: "قُبل",
  portfolio: "في الحافظة",
  deposited: "أُودع",
  cleared: "حُصّل",
  bounced: "ارتجع",
  endorsed: "ظُهّر",
  issued: "صدر",
};

const MOVE: Readonly<Record<string, string>> = {
  receipt: "استلام",
  issue: "صرف",
  transfer: "نقل",
  count: "جرد",
  adjustment: "تسوية",
  return_in: "مرتجع وارد",
  return_out: "مرتجع صادر",
  reversal: "عكس",
  assembly: "تجميع",
  disassembly: "تفكيك",
};
const TASK: Readonly<Record<string, string>> = { pick: "سحب", putaway: "تسكين", replenish: "إعادة تعبئة", move: "نقل", count: "جرد", pack: "تغليف", load: "تحميل" };
const DISPOSITION: Readonly<Record<string, string>> = { restock: "أُعيد للمخزون", quarantine: "إلى الحجر", scrap: "إتلاف" };
const ROLE: Readonly<Record<string, string>> = { owner: "مالك", manager: "مدير", staff: "موظف" };

const str = (v: unknown) => (v === undefined || v === null || v === "" ? "" : String(v));
const qty = (v: unknown) => (str(v) && Number.isFinite(Number(v)) ? count(Number(v), "unit") : "");
const join = (...parts: string[]) => parts.filter(Boolean).join(" · ");

export function auditEntity(entity: string): string {
  return AUDIT_ENTITIES[entity] ?? "سجل";
}

/** ما حدث في سطر واحد: «استلام · خوذة أمان أصفر · 20 وحدة · PO-1006». */
export function describeAudit(e: AuditLike): string {
  const s = e.summary;
  const item = str(e.item);
  const status = AUDIT_STATUS[str(s.status)] ?? "";
  switch (e.entity) {
    case "stock_movements":
      return join(MOVE[str(s.movement_type)] ?? "حركة", item, qty(s.quantity), str(s.reference));
    case "stock_locations":
      return join(str(s.path) || str(s.code), str(s.name), s.on_hold ? "محجور" : "", str(s.capacity) ? `سعة ${Number(s.capacity)}` : "");
    case "product_variants":
      return join(item || str(s.name), str(s.sku), s.status === "archived" ? "موقوف" : "", str(s.reorder_point) ? `حد الطلب ${Number(s.reorder_point)}` : "");
    case "reservations":
      return join(str(s.order_ref), item, qty(s.quantity), status);
    case "stock_holds":
      return join(item, str(s.lot_code), str(s.reason), s.released_at ? "رُفع" : "");
    case "tenant_features":
      return s.enabled ? "مفعّلة" : "مقفلة";
    case "memberships":
      return ROLE[str(s.role)] ?? "";
    case "warehouse_tasks":
      return join(TASK[str(s.kind)] ?? "", item, qty(s.quantity), status);
    case "rma_lines":
      return join(item, qty(s.quantity), DISPOSITION[str(s.disposition)] ?? "بانتظار الفرز");
    case "pick_lines":
      return join(item, qty(s.quantity), s.picked_at ? "سُحب" : "بانتظار السحب");
    case "packages":
      return join(str(s.order_ref), str(s.sscc), status);
    case "dock_appointments":
      return join(str(s.reference), str(s.carrier), str(s.vehicle), status);
    case "variant_uoms":
      return join(item, str(s.label), str(s.factor) ? `× ${Number(s.factor)}` : "");
    case "replenishment_rules":
      return join(item, `من ${Number(s.min_qty ?? 0)} إلى ${Number(s.max_qty ?? 0)}`);
    case "api_keys":
      return join(str(s.name), s.revoked_at ? "أُلغي" : "");
    default:
      return join(str(s.display_number) || str(s.reference) || str(s.code), str(s.name), str(s.order_ref), status);
  }
}
