// ما يرسله مالك المنصة إلى تطبيق مثبّت: ميزاته ورسالة تظهر داخله. يصل مع التفعيل والتجديد.
import { isFeatureId, type FeatureId } from "../features";

export interface AppControl {
  /** يزيد مع كل تغيير؛ الجهاز يعيده ليُعرف أن التغيير وصل. */
  rev: number;
  /** ما فُتح أو أُقفل صراحةً. ما لم يُذكر على افتراضيه. */
  features: Partial<Record<FeatureId, boolean>>;
  notice: { text: string; at: string } | null;
}

export function parseFeatures(raw: unknown): AppControl["features"] {
  if (typeof raw !== "object" || raw === null) return {};
  return Object.fromEntries(Object.entries(raw).filter(([k, v]) => isFeatureId(k) && typeof v === "boolean"));
}

/** رد الخادم كما وصل الجهاز. خادم أقدم لا يرسله: null، فلا يتغير شيء. */
export function parseControl(raw: unknown): AppControl | null {
  if (typeof raw !== "object" || raw === null) return null;
  const c = raw as Record<string, unknown>;
  if (typeof c.rev !== "number" || !Number.isInteger(c.rev)) return null;
  const n = c.notice as { text?: unknown; at?: unknown } | null | undefined;
  return { rev: c.rev, features: parseFeatures(c.features), notice: n && typeof n.text === "string" && typeof n.at === "string" ? { text: n.text.slice(0, 500), at: n.at } : null };
}
