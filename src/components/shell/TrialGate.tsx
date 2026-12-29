// بوابة قفل المتجر: بعد انتهاء التجربة، أو إيقاف الاشتراك من مالك المنصة، أو انتهاء الترخيص الشهري
// يُغلق الموقع بالكامل للعميل، وتحلّ محل كل الصفحات شاشة واحدة: الرسالة + التواصل مع الدعم + الخروج.
// البيانات تبقى محفوظة (والحركات المعلّقة على الجهاز تبقى في IndexedDB حتى التجديد).
// التواصل من متغيرات البيئة: SUPPORT_WHATSAPP (رقم دولي) و SUPPORT_EMAIL.
import { DesktopLock } from "@/components/desktop/DesktopLicense";
import { DESKTOP, EDITION, TERMS } from "@/core/edition";
import type { ReactNode } from "react";
import { signOutAction } from "@/server/actions/auth";
import { getTrialLock, type StoreLockReason } from "@/server/auth/session";
import { ExpiryWatch } from "./ExpiryWatch";
import { Icon } from "./icons";

const COPY: Readonly<Record<StoreLockReason, { title: string; body: (name: string) => string; ask: string }>> = {
  trial: {
    title: "انتهت الفترة التجريبية",
    body: (n) => `توقف الوصول إلى ${TERMS.place} «${n}». بياناتك محفوظة بأمان وتعود كما هي فور تفعيل الاشتراك.`,
    ask: `انتهت الفترة التجريبية ل${TERMS.place}`,
  },
  suspended: {
    title: `اشتراك ${TERMS.thePlace} موقوف`,
    body: (n) => `أُوقف اشتراك ${TERMS.place} «${n}». بياناتك وحركاتك المعلّقة على أجهزتك محفوظة، وتُستأنف المزامنة فور إعادة التفعيل.`,
    ask: `اشتراك ${TERMS.place} موقوف`,
  },
  expired: {
    title: "انتهى الاشتراك الشهري",
    body: (n) => `انتهت مدة اشتراك ${TERMS.place} «${n}» (35 يوماً). جدّد الاشتراك الشهري وسيعود كل شيء كما هو، بما فيه الحركات المعلّقة على أجهزتك.`,
    ask: `انتهى الاشتراك الشهري ل${TERMS.place}`,
  },
};

export async function TrialGate({ children }: { children: ReactNode }) {
  const lock = await getTrialLock();
  if (!lock) return <>{children}<ExpiryWatch /></>;
  if (DESKTOP) return <DesktopLock />;

  const phone = (process.env.SUPPORT_WHATSAPP ?? "").replace(/\D/g, "");
  const email = (process.env.SUPPORT_EMAIL ?? "").trim();
  const copy = COPY[lock.reason];
  const message = `مرحباً، ${copy.ask} «${lock.tenantName}» وأرغب بتفعيل الاشتراك.`;

  return (
    <section aria-labelledby="trial-ended-title" className="mx-auto flex max-w-lg flex-col items-center py-10 text-center sm:py-16">
      <span className="flex size-16 items-center justify-center rounded-3xl bg-amber-100 text-amber-700 ring-1 ring-amber-300/60">
        <Icon name="history" className="size-8" />
      </span>
      <h1 id="trial-ended-title" className="mt-6 text-2xl font-bold text-ink-900">
        {copy.title}
      </h1>
      <p className="mt-3 text-base leading-relaxed text-ink-600">{copy.body(lock.tenantName)}</p>
      <p className="mt-2 text-base font-medium text-ink-800">للتفعيل، تواصل مع الدعم:</p>

      <div className="mt-6 flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
        {phone ? (
          <a
            href={`https://wa.me/${phone}?text=${encodeURIComponent(message)}`}
            target="_blank"
            rel="noreferrer"
            className="rounded-2xl bg-emerald-600 px-6 py-3 text-sm font-semibold text-night transition-colors hover:bg-emerald-500"
          >
            تواصل عبر واتساب
          </a>
        ) : null}
        {email ? (
          <a
            href={`mailto:${email}?subject=${encodeURIComponent(`تفعيل اشتراك ${EDITION.name}`)}&body=${encodeURIComponent(message)}`}
            className="rounded-2xl bg-paper px-6 py-3 text-sm font-semibold text-ink-800 shadow-card ring-1 ring-ink-900/10 transition-colors hover:ring-ink-900/20"
          >
            راسلنا بالبريد <span dir="ltr" className="ltr-value font-normal text-ink-500">{email}</span>
          </a>
        ) : null}
      </div>
      {!phone && !email ? <p className="mt-2 text-sm text-ink-500">تواصل مع الجهة التي أرسلت لك رابط التجربة.</p> : null}

      <form action={signOutAction} className="mt-8">
        <button className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm text-ink-600 transition-colors hover:bg-ink-900/5">
          <Icon name="logout" className="size-4" />
          تسجيل الخروج
        </button>
      </form>
    </section>
  );
}
