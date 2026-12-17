"use client";
// سجل التدقيق الحي: يبدأ بآخر الأحداث من الخادم، ثم يستطلع الجديد كل 4 ثوانٍ (أثناء ظهور التبويب فقط).
// الأحداث الجديدة تدخل بـ feedback-in؛ لا حركة مستمرة.
import { useCallback, useEffect, useRef, useState } from "react";
import { useActiveInterval } from "@/lib/use-active-interval";
import type { AuditEvent } from "@/core/services/analytics";
import { fetchAuditAction } from "@/server/actions/wms";
import { Badge, type Tone } from "@/components/ui/kit";

const ENTITY: Record<string, string> = {
  stock_movements: "حركة مخزون",
  stock_locations: "موقع",
  product_variants: "نسخة صنف",
  stock_holds: "حجر صنف",
  reservations: "حجز",
  receiving_orders: "أمر استلام",
  rma_orders: "مرتجع",
  rma_lines: "سطر مرتجع",
  shipments: "شحنة تحويل",
  pick_lists: "قائمة تجهيز",
  pick_lines: "سطر تجهيز",
  cycle_counts: "جرد دوري",
  memberships: "عضوية",
  tenant_features: "ميزة",
  // المحاسبة: تُدقَّق أفعال المستخدم فقط (لا التهيئة الآلية)، فلا يظهر أثر للوحدة وهي مخفية
  acc_settings: "إعدادات المحاسبة",
  acc_accounts: "حساب",
  acc_periods: "فترة محاسبية",
};
const ACTION: Record<AuditEvent["action"], { label: string; tone: Tone }> = {
  insert: { label: "إنشاء", tone: "emerald" },
  update: { label: "تعديل", tone: "sky" },
  delete: { label: "حذف", tone: "rose" },
};
const MOVE: Record<string, string> = {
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

function describe(e: AuditEvent): string {
  const s = e.summary as Record<string, string | number | boolean | null>;
  const qty = s.quantity !== undefined && s.quantity !== null ? Number(s.quantity) : null;
  switch (e.entity) {
    case "stock_movements":
      return [MOVE[String(s.movement_type)] ?? s.movement_type, qty !== null ? `${qty}` : "", s.reference ? `· ${s.reference}` : ""].join(" ");
    case "stock_locations":
      return `${s.path ?? s.code}${s.on_hold ? " · محجور" : ""}${s.capacity ? ` · سعة ${s.capacity}` : ""}`;
    case "product_variants":
      return `${s.sku}${s.reorder_point ? ` · حد الطلب ${s.reorder_point}` : ""}`;
    case "reservations":
      return `${s.order_ref} · ${qty ?? ""} · ${s.status}`;
    case "tenant_features":
      return `${s.feature} → ${s.enabled ? "مفعّلة" : "مقفلة"}`;
    default:
      return [s.reference, s.status, s.reason, s.disposition].filter((x) => x !== undefined && x !== null && x !== "").join(" · ");
  }
}

const timeFmt = new Intl.DateTimeFormat("ar", { timeStyle: "medium", dateStyle: "short" });

/** الفاعل: عضو باسمه، أو مفتاح API ببادئته (لا يُخلط بشخص)، أو النظام. */
function actorLabel(actor: string | null, names: Readonly<Record<string, string>>): string {
  if (!actor) return "النظام / الإدارة";
  if (actor.startsWith("api_")) return `تكامل API · wh_${actor.slice(4)}`;
  return names[actor] ?? "مستخدم";
}

export function AuditFeed({ initial, names }: { initial: readonly AuditEvent[]; names: Readonly<Record<string, string>> }) {
  const [events, setEvents] = useState<AuditEvent[]>([...initial]);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const latest = useRef<string | null>(initial[0]?.occurredAt ? new Date(initial[0].occurredAt).toISOString() : null);

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const tick = useCallback(async () => {
    try {
      const next = await fetchAuditAction(latest.current);
      if (!mounted.current || next.length === 0) return;
      latest.current = new Date(next[0]!.occurredAt).toISOString();
      setFresh(new Set(next.map((e) => e.id)));
      setEvents((prev) => [...next, ...prev].slice(0, 300));
    } catch {
      // الشبكة متقطعة: نحاول في الدورة القادمة
    }
  }, []);
  // كل 10 ثوانٍ أثناء الاستخدام فقط؛ يتوقف بعد دقيقتين بلا تفاعل (لا يوقظ قاعدة البيانات)
  useActiveInterval(() => void tick(), 10_000);

  return (
    <div className="space-y-3">
      <p className="flex items-center gap-2 text-xs text-ink-500" role="status">
        <span className="relative inline-flex size-2" aria-hidden="true">
          <span className="sync-ping absolute inset-0 rounded-full bg-emerald-500" />
          <span className="relative size-2 rounded-full bg-emerald-500" />
        </span>
        مباشر — يتحدث تلقائياً أثناء استخدامك للصفحة
      </p>
      <ol className="-mx-5 divide-y divide-ink-900/5 border-t border-ink-900/5" aria-live="polite">
        {events.map((e) => (
          <li key={e.id} className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2.5 text-sm ${fresh.has(e.id) ? "feedback-in bg-brand-400/[0.06]" : ""}`}>
            <span className="ltr-value w-36 shrink-0 text-xs text-ink-500">{timeFmt.format(new Date(e.occurredAt))}</span>
            <Badge tone={ACTION[e.action].tone} dot>
              {ACTION[e.action].label}
            </Badge>
            <span className="font-medium text-ink-900">{ENTITY[e.entity] ?? e.entity}</span>
            <span className="min-w-0 flex-1 truncate text-ink-600" dir="auto">
              {describe(e)}
            </span>
            <span className="text-xs text-ink-500">{actorLabel(e.actor, names)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
