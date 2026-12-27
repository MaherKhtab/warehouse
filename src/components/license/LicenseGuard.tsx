"use client";
// حارس ترخيص الأوفلاين في المتصفح: يفحص الشهادة المحلية (التوقيع، المتجر والمستخدم، مدة 35 يوماً،
// وعدم إرجاع الساعة) قبل السماح بالعمل، ويجددها من الخادم عند كل اتصال.
// عند القفل: شاشة عربية تغطي الموقع كله وتطلب الاتصال وتجديد الاشتراك؛ المحتوى يبقى مُحمَّلاً لكن
// خاملاً (inert)، والحركات المعلّقة في IndexedDB لا تُحذف وتُرسل تلقائياً بعد التجديد.
import { count } from "@/lib/arabic";
import type { ReactNode } from "react";
import { LOCK_TEXT, shouldLock } from "@/core/license/guard";
import { useLicense } from "@/lib/license/license-client";
import { useOutbox } from "@/lib/offline/outbox-client";
import { Icon } from "@/components/shell/icons";
import { btn } from "@/components/ui/styles";

interface Props {
  userId: string;
  tenantId: string;
  /** الخادم أقفل المتجر بنفسه (شاشة TrialGate ظاهرة): نجدد/نلغي الترخيص المحلي فقط دون شاشة ثانية. */
  serverLocked: boolean;
  children: ReactNode;
}

export function LicenseGuard({ userId, tenantId, serverLocked, children }: Props) {
  const { snapshot, manager } = useLicense(userId, tenantId);
  const verdict = snapshot.verdict;
  const locked = !serverLocked && shouldLock(snapshot);

  return (
    <>
      <div inert={locked} aria-hidden={locked || undefined}>
        {children}
      </div>
      {locked && verdict && !verdict.ok ? (
        <LicenseLockScreen
          userId={userId}
          tenantId={tenantId}
          title={LOCK_TEXT[verdict.reason].title}
          body={verdict.message || LOCK_TEXT[verdict.reason].body}
          online={snapshot.online}
          renewing={snapshot.renewing}
          onRetry={() => void manager.renew(true)}
        />
      ) : null}
    </>
  );
}

function LicenseLockScreen(props: {
  userId: string;
  tenantId: string;
  title: string;
  body: string;
  online: boolean;
  renewing: boolean;
  onRetry: () => void;
}) {
  const { snapshot: outbox } = useOutbox(props.userId, props.tenantId);
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="license-lock-title"
      aria-describedby="license-lock-body"
      className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-canvas/95 p-4 backdrop-blur-sm"
    >
      <section className="flex w-full max-w-lg flex-col items-center rounded-4xl bg-paper px-6 py-10 text-center shadow-card ring-1 ring-ink-900/[0.06]">
        <span className="flex size-16 items-center justify-center rounded-3xl bg-amber-100 text-amber-700 ring-1 ring-amber-300/60">
          <Icon name="shield" className="size-8" />
        </span>
        <h1 id="license-lock-title" className="mt-6 text-2xl font-bold text-ink-900">
          {props.title}
        </h1>
        <p id="license-lock-body" className="mt-3 text-base leading-relaxed text-ink-600">
          {props.body}
        </p>

        <p className="mt-5 w-full rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900 ring-1 ring-emerald-600/15">
          {outbox.pending > 0
            ? `على هذا الجهاز ${count(outbox.pending, "movement")} بانتظار الإرسال. لن يُحذف شيء، ويُرسل تلقائياً فور التجديد.`
            : "بياناتك محفوظة على هذا الجهاز ولن يُحذف منها شيء."}
        </p>

        <button type="button" onClick={props.onRetry} disabled={!props.online || props.renewing} className={`${btn("primary")} mt-6 min-w-48`}>
          {props.renewing ? "جارٍ التحقق..." : "أعد التحقق الآن"}
        </button>
        <p className="mt-3 flex items-center gap-2 text-sm text-ink-500" role="status" aria-live="polite">
          <span className={`inline-block size-2 rounded-full ${props.online ? "bg-emerald-500" : "bg-amber-500"}`} aria-hidden="true" />
          {props.online ? "متصل بالإنترنت" : "لا يوجد اتصال بالإنترنت — اتصل ثم أعد المحاولة"}
        </p>
      </section>
    </div>
  );
}
