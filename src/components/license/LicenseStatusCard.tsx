"use client";
// ترخيص هذا الجهاز: الأيام المتبقية للعمل دون اتصال قبل الحاجة لإعادة المزامنة، وآخر تجديد، وزر تجديد يدوي.
import { count } from "@/lib/arabic";
import { formatDateTime } from "@/lib/format";
import { useLicense } from "@/lib/license/license-client";
import { LOCK_TEXT } from "@/core/license/guard";
import { btn } from "@/components/ui/styles";

export function LicenseStatusCard({ userId, tenantId }: { userId: string; tenantId: string }) {
  const { snapshot: s, manager } = useLicense(userId, tenantId);
  const v = s.verdict;

  if (!s.checked || !v) {
    return <p className="text-sm text-ink-500">جارٍ فحص ترخيص هذا الجهاز...</p>;
  }

  const tone = !v.ok ? "rose" : v.daysLeft <= 5 ? "amber" : "emerald";
  const ring = { rose: "bg-rose-50 text-rose-900 ring-rose-600/15", amber: "bg-amber-50 text-amber-900 ring-amber-600/20", emerald: "bg-emerald-50 text-emerald-900 ring-emerald-600/15" }[tone];

  return (
    <div className="space-y-4">
      <div className={`rounded-2xl px-4 py-4 ring-1 ${ring}`} role="status" aria-live="polite">
        {v.ok ? (
          <>
            <p className="text-sm">متبقٍ للعمل دون اتصال على هذا الجهاز:</p>
            <p className="mt-1 text-3xl font-bold">{count(v.daysLeft, "day")}</p>
            <p className="mt-1 text-xs opacity-80">
              حتى {formatDateTime(v.expiresAt)} — يتجدد تلقائياً لـ 35 يوماً عند كل اتصال.
            </p>
          </>
        ) : (
          <>
            <p className="font-semibold">{LOCK_TEXT[v.reason].title}</p>
            <p className="mt-1 text-sm">{v.message || LOCK_TEXT[v.reason].body}</p>
          </>
        )}
      </div>
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-ink-500">آخر تجديد من الخادم</dt>
          <dd className="font-medium text-ink-900">{s.renewedAt ? formatDateTime(s.renewedAt) : "لم يُجدَّد بعد"}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-500">الاتصال</dt>
          <dd className="font-medium text-ink-900">{s.online ? "متصل" : "دون اتصال"}</dd>
        </div>
      </dl>
      <button type="button" onClick={() => void manager.renew(true)} disabled={!s.online || s.renewing} className={btn("secondary", "sm")}>
        {s.renewing ? "جارٍ التجديد..." : "جدّد الترخيص الآن"}
      </button>
    </div>
  );
}
