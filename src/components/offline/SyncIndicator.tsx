"use client";
// مؤشر الاتصال والطابور في الشريط العلوي: الحالة بالكلمة واللون معاً، العدد المعلّق، وزر المزامنة اليدوية.
// عند اكتمال مزامنة حركات معلّقة يظهر «تمت المزامنة ✓» لحظياً (pop) ثم يعود المؤشر لحالته.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useOutbox } from "@/lib/offline/outbox-client";
import { btn } from "@/components/ui/styles";

const DONE_MS = 2500;

export function SyncIndicator({ userId, tenantId }: { userId: string; tenantId: string }) {
  const { snapshot: s, manager } = useOutbox(userId, tenantId);
  const [justSynced, setJustSynced] = useState(false);
  const prevPending = useRef(s.pending);

  // انتقال المعلّق من >0 إلى 0 مع الاتصال = مزامنة اكتملت الآن
  useEffect(() => {
    const was = prevPending.current;
    prevPending.current = s.pending;
    if (!(was > 0 && s.pending === 0 && s.online && s.failed === 0)) return;
    const show = setTimeout(() => setJustSynced(true), 0);
    const hide = setTimeout(() => setJustSynced(false), DONE_MS);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, [s.pending, s.online, s.failed]);

  const storageCritical = s.storage?.level === "critical";
  // التأكيد لا يحجب أبداً حالة أحدث (انقطاع، حركة جديدة معلّقة، فشل)
  const showDone = justSynced && s.online && s.pending === 0 && s.failed === 0 && !s.syncing;
  const tone = !s.online
    ? "bg-amber-500"
    : s.failed > 0 || storageCritical
      ? "bg-rose-500"
      : s.pending > 0 || s.syncing
        ? "bg-sky-500"
        : "bg-emerald-500";
  const label = !s.online
    ? "دون اتصال"
    : s.syncing
      ? "جارٍ المزامنة..."
      : storageCritical
        ? "مساحة الجهاز شبه ممتلئة"
        : s.failed > 0
          ? `${s.failed} تحتاج مراجعة`
          : s.pending > 0
            ? `${s.pending} بانتظار المزامنة`
            : "متصل";

  return (
    <span className="flex items-center gap-2 text-xs" role="status" aria-live="polite">
      <Link
        href="/stock#outbox"
        className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 max-sm:min-h-8 ring-1 transition-colors duration-200 ${
          showDone ? "bg-emerald-50 text-emerald-800 ring-emerald-600/20" : "bg-paper text-ink-700 ring-ink-900/10 hover:ring-ink-900/20"
        }`}
      >
        <span className="relative inline-flex size-2" aria-hidden="true">
          {s.syncing ? <span className={`sync-ping absolute inset-0 rounded-full ${tone}`} /> : null}
          <span className={`relative inline-block size-2 rounded-full ${tone}`} />
        </span>
        {showDone ? (
          <span key="done" className="pop-in whitespace-nowrap font-medium max-sm:sr-only">
            تمت المزامنة ✓
          </span>
        ) : (
          <span key="label" className={`whitespace-nowrap ${label === "متصل" ? "max-sm:sr-only" : ""}`}>{label}</span>
        )}
        {s.online && s.pending > 0 && s.failed > 0 ? <span className="text-ink-500">· {s.pending} معلّقة</span> : null}
      </Link>
      {s.pending > 0 ? (
        <button type="button" onClick={() => void manager.syncNow()} disabled={!s.online || s.syncing} className={`${btn("secondary", "xs")} max-sm:hidden`}>
          مزامنة
        </button>
      ) : null}
    </span>
  );
}
