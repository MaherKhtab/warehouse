// شريط الفترة التجريبية للعميل: متبقٍ كم يوماً، أو «قراءة فقط» بعد الانتهاء مع طريقة التفعيل.
// الحالة من قاعدة البيانات (app.trial_state)؛ لا يظهر لمتجر مفعّل دائماً أو حين يُلغي المالك فرض التجربة.
import { getTrialState } from "@/core/services/trial";
import { getStoreContext, getTrialLock } from "@/server/auth/session";
import { DESKTOP } from "@/core/edition";
import { AppNotice } from "./AppNotice";
import { Icon } from "./icons";
import { ViewingBanner } from "./ViewingBanner";

/** رسالة كايروس لهذا التطبيق، من غرفة التحكم. */
async function Notice() {
  if (!DESKTOP) return null;
  const { desktopState } = await import("@/server/desktop");
  const { notice } = await desktopState();
  return notice ? <AppNotice text={notice.text} at={notice.at} /> : null;
}

export async function TrialBanner() {
  return <><Notice /><Trial /></>;
}

async function Trial() {
  const ctx = await getStoreContext();
  if (ctx?.viewing) return <ViewingBanner store={ctx.tenant.name} />;
  if (!ctx || (await getTrialLock())) return null; // المقفل يرى شاشة الإغلاق بدلاً من الشريط
  const st = await getTrialState(ctx.db, ctx.tenant.id);
  if (!st || st.plan !== "trial" || !st.enforced) return null;
  const phone = (process.env.SUPPORT_WHATSAPP ?? "").replace(/\D/g, "");
  const contact = phone ? `https://wa.me/${phone}?text=${encodeURIComponent(`أرغب بتفعيل اشتراك مستودع «${ctx.tenant.name}»`)}` : null;

  if (st.expired) {
    return (
      <div role="status" className="no-print border-b border-amber-300/60 bg-amber-50">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-2.5 text-sm text-amber-900 sm:px-6">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-amber-400 text-amber-950">
            <Icon name="history" className="size-4" />
          </span>
          <span className="min-w-0 flex-1">
            <b>انتهت فترتك التجريبية.</b> بياناتك محفوظة ويمكنك عرضها وطباعة تقاريرها، لكن تسجيل الجديد متوقف حتى تفعيل الاشتراك.
          </span>
          {contact ? (
            <a href={contact} target="_blank" rel="noreferrer" className="rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-night hover:bg-emerald-500">
              فعّل الاشتراك عبر واتساب
            </a>
          ) : null}
        </div>
      </div>
    );
  }
  const left = st.daysLeft ?? 0;
  return (
    <div className="no-print border-b border-brand-500/15 bg-brand-500/[0.06]">
      <div className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-1.5 text-xs text-brand-600 sm:px-6">
        <Icon name="history" className="size-3.5" />
        <span>
          فترة تجريبية كاملة الميزات · متبقٍ <b className="ltr-value">{left}</b> {left === 1 ? "يوم" : left === 2 ? "يومان" : left <= 10 ? "أيام" : "يوماً"}
        </span>
        {contact && left <= 3 ? (
          <a href={contact} target="_blank" rel="noreferrer" className="ms-auto font-semibold underline-offset-2 hover:underline">
            فعّل الاشتراك
          </a>
        ) : null}
      </div>
    </div>
  );
}
