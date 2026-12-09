// أسماء أنواع الحركات وألوانها الدلالية (DESIGN.md): وارد أخضر، صادر وردي، داخلي سماوي، جرد/تسوية بنفسجي.
import type { MovementType } from "@/core/services/inventory";
import type { Tone } from "@/components/ui/kit";

export const MOVEMENT_META: Record<MovementType, { label: string; tone: Tone }> = {
  receipt: { label: "استلام", tone: "emerald" },
  return_in: { label: "مرتجع وارد", tone: "emerald" },
  issue: { label: "صرف", tone: "rose" },
  return_out: { label: "مرتجع صادر", tone: "rose" },
  transfer: { label: "نقل", tone: "sky" },
  adjustment: { label: "تسوية", tone: "violet" },
  count: { label: "جرد", tone: "violet" },
  reversal: { label: "عكس", tone: "neutral" },
  assembly: { label: "تجميع طقم", tone: "brand" },
  disassembly: { label: "تفكيك طقم", tone: "brand" },
};
