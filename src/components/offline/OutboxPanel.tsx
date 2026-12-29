"use client";
// قائمة طابور الحركات على هذا الجهاز: حالة كل حركة، سبب الفشل، إعادة المحاولة أو الإخفاء.
import { count } from "@/lib/arabic";
import { formatDateTime } from "@/lib/format";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useOutbox } from "@/lib/offline/outbox-client";
import { PLAIN } from "@/core/edition";
import { Notice } from "@/components/ui/layout";
import { btn } from "@/components/ui/styles";
import type { OutboxEntry, OutboxStatus } from "@/lib/offline/types";

const STATUS: Readonly<Record<OutboxStatus, { label: string; tone: string }>> = {
  pending: { label: "بانتظار المزامنة", tone: "bg-sky-50 text-sky-800" },
  syncing: { label: "جارٍ الإرسال", tone: "bg-brand-400/15 text-brand-600" },
  synced: { label: "تمت المزامنة", tone: "bg-emerald-50 text-emerald-800" },
  failed: { label: "تحتاج مراجعة", tone: "bg-rose-50 text-rose-800" },
};

const RECENT_SYNCED = 5;

export function OutboxPanel({ userId, tenantId }: { userId: string; tenantId: string }) {
  const { snapshot: s, manager } = useOutbox(userId, tenantId);
  const router = useRouter();

  // حركة تزامنت في الخلفية (اتصال عاد، تبويب آخر...) → تحديث بيانات الصفحة من الخادم.
  useEffect(() => {
    if (s.syncedVersion > 0) router.refresh();
  }, [s.syncedVersion, router]);

  const open = s.entries.filter((e) => e.status !== "synced" && !e.dismissed);
  const recent = s.entries
    .filter((e) => e.status === "synced")
    .sort((a, b) => (b.syncedAt ?? 0) - (a.syncedAt ?? 0))
    .slice(0, RECENT_SYNCED);
  const rows: OutboxEntry[] = [...open, ...recent];

  if (PLAIN && open.length === 0 && !s.storage?.message && s.available) return null; // لا شيء ينتظر: لا بطاقة فارغة
  return (
    <section id="outbox" className="space-y-3 rounded-2xl bg-paper p-5 shadow-card ring-1 ring-ink-900/5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[0.95rem] font-semibold text-ink-900">حركات هذا الجهاز</h2>
        <div className="flex items-center gap-2 text-xs">
          <span className={s.online ? "text-emerald-700" : "text-amber-700"}>{s.online ? "متصل" : "دون اتصال"}</span>
          {s.storage?.persisted !== null && s.storage?.persisted !== undefined ? (
            <span className="text-ink-500">· {s.storage.persisted ? "تخزين دائم" : "تخزين غير دائم"}</span>
          ) : null}
          <button
            type="button"
            onClick={() => void manager.syncNow()}
            disabled={!s.online || s.syncing || s.pending === 0}
            className={btn("secondary", "xs")}
          >
            {s.syncing ? "جارٍ المزامنة..." : "مزامنة الآن"}
          </button>
        </div>
      </div>

      {s.storage?.message ? <Notice tone={s.storage.level === "critical" ? "danger" : "warning"}>{s.storage.message}</Notice> : null}
      {!s.available && s.storageError ? <Notice tone="warning">{s.storageError}</Notice> : null}
      {s.online && s.pending > 0 && s.blockedBy ? <Notice tone="info">المزامنة متوقفة مؤقتاً: {s.blockedBy.message}</Notice> : null}
      {!s.online && s.pending > 0 ? (
        <Notice tone="warning" title="أنت دون اتصال">
          على هذا الجهاز {count(s.pending, "movement")} بانتظار الإرسال، وستُرسل تلقائياً عند عودة الاتصال.
        </Notice>
      ) : null}

      {rows.length === 0 ? (
        <p className="text-sm text-ink-500">لا توجد حركات معلّقة على هذا الجهاز.</p>
      ) : (
        <ul className="-mx-5 divide-y divide-ink-900/5 border-t border-ink-900/5 text-sm">
          {rows.map((e) => (
            <li key={e.idempotencyKey} className="feedback-in flex flex-wrap items-start justify-between gap-3 px-5 py-2.5">
              <div className="space-y-0.5">
                <p>
                  <span className="font-medium">{e.summary.kindLabel}</span> · <span className="ltr-value">{e.summary.item}</span>{" "}
                  · <bdi>{e.summary.quantity}</bdi>
                </p>
                <p className="text-xs text-ink-500">
                  {/* bdi: يعزل اتجاه كل جزء حتى لا يختلط المسار اللاتيني بالتاريخ العربي */}
                  <bdi>{e.summary.route}</bdi> · <bdi>{formatDateTime(e.createdAt)}</bdi>
                  {e.attempts > 1 ? ` · ${count(e.attempts, "attempt")}` : ""}
                  {e.duplicate ? " · كانت مسجلة مسبقاً" : ""}
                </p>
                {e.lastError && e.status !== "synced" ? (
                  <p className={`text-xs ${e.status === "failed" ? "text-rose-700" : "text-ink-500"}`}>{e.lastError.message}</p>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                {/* key بالحالة: تغيّرها (معلّقة ← تمت المزامنة) يظهر بـ pop */}
                <span key={e.status} className={`pop-in rounded-full px-2 py-0.5 text-xs font-medium ${STATUS[e.status].tone}`}>
                  {STATUS[e.status].label}
                </span>
                {e.status === "failed" ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void manager.retry(e.idempotencyKey)}
                      className={btn("secondary", "xs")}
                    >
                      إعادة المحاولة
                    </button>
                    <button
                      type="button"
                      onClick={() => void manager.dismiss(e.idempotencyKey)}
                      className={btn("ghost", "xs")}
                    >
                      إخفاء
                    </button>
                  </>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
