// نصوص محطات حلقة المستودع — وحدة عادية (لا "use client") حتى تقرأها مكونات الخادم والعميل معاً.
import type { StationKey } from "@/core/dashboard/tower-layout";

export interface StationText {
  label: string;
  unit: string;
  href: string;
  flowLabel: string;
}

export const STATION_TEXT: Readonly<Record<StationKey, StationText>> = {
  dock: { label: "الأرصفة", unit: "شاحنة اليوم", href: "/yard", flowLabel: "شاحنات فُرّغت" },
  receive: { label: "الاستلام", unit: "وحدة متوقعة", href: "/inbound", flowLabel: "سطور استلام" },
  putaway: { label: "التسكين", unit: "مهمة نقل", href: "/tasks", flowLabel: "نقل إلى الرفوف" },
  storage: { label: "التخزين", unit: "وحدة بالرصيد", href: "/stock", flowLabel: "سطور صرف" },
  pick: { label: "التجهيز", unit: "سطر مفتوح", href: "/waves", flowLabel: "قطع غُلّفت" },
  pack: { label: "التغليف", unit: "بانتظار التغليف", href: "/packing", flowLabel: "كراتين أُغلقت" },
  ship: { label: "الشحن", unit: "بوليصة جاهزة", href: "/shipping", flowLabel: "شحنات غادرت" },
};
