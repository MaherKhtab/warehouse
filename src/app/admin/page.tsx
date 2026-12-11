import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { FEATURES } from "@/core/features";
import { adminCountUsers, adminListTenants } from "@/core/services/features";
import { isPlatformAdmin, requireUser } from "@/server/auth/session";
import { getRuntime } from "@/server/db";
import { btn, inputClass } from "@/components/ui/styles";
import { TenantFeatureToggles } from "@/components/wms/TenantFeatureToggles";
import { ActionButton, ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { adminGetTrialSettings, daysLeft } from "@/core/services/trial";
import { trialAction, trialSettingsAction } from "@/server/actions/platform";
import { requestTime } from "@/server/clock";
import { Avatar, Badge, Code, Stat, StatStrip } from "@/components/ui/kit";
import { Card, Loading, Notice, PageHeader } from "@/components/ui/layout";
import { formatDate } from "@/components/wms/common";

export const metadata: Metadata = { title: "إدارة المنصة" };

const TOGGLES = FEATURES.map(({ id, label, group, dbEnforced }) => ({ id, label, group, dbEnforced }));
const SHOWN = 20;
type Search = Promise<Record<string, string | string[] | undefined>>;

async function AdminContent({ searchParams }: { searchParams: Search }) {
  await requireUser();
  if (!(await isPlatformAdmin())) {
    return <Notice tone="danger" title="غير مصرح">هذه اللوحة لمالك المنصة فقط (PLATFORM_ADMIN_EMAILS).</Notice>;
  }
  const { admin } = await getRuntime();
  if (!admin) return <Notice tone="warning">اتصال الإدارة غير مهيأ: اضبط MIGRATION_DATABASE_URL في الإنتاج.</Notice>;
  const [all, trial, users] = await Promise.all([adminListTenants(admin), adminGetTrialSettings(admin), adminCountUsers(admin)]);
  const now = new Date(requestTime());
  const trialOf = (t: (typeof all)[number]) => {
    if (t.plan !== "trial") return { label: "مفعّل دائماً", tone: "emerald" as const, expired: false };
    const left = daysLeft(t.trialEndsAt, now);
    if (!trial.enforced) return { label: `تجربة (الحد موقوف) · ${left ?? "—"} يوماً`, tone: "sky" as const, expired: false };
    return left === 0 ? { label: "انتهت التجربة · الموقع مغلق", tone: "rose" as const, expired: true } : { label: `تجربة · متبقٍ ${left} يوماً`, tone: "amber" as const, expired: false };
  };
  const subscribers = all.filter((t) => t.plan !== "trial").length;
  const trialCount = all.length - subscribers;
  const expiredCount = all.filter((t) => trialOf(t).expired).length;
  const q = typeof (await searchParams).q === "string" ? ((await searchParams).q as string).trim().toLowerCase() : "";
  const matching = q
    ? all.filter((t) => t.name.toLowerCase().includes(q) || t.slug.includes(q) || t.ownerEmails.some((e) => e.toLowerCase().includes(q)))
    : all;
  const activeWeek = all.filter((t) => t.lastActivityAt && now.getTime() - t.lastActivityAt.getTime() < 7 * 86_400_000).length;
  const tenants = matching.slice(0, SHOWN);

  return (
    <div className="space-y-6">
      <StatStrip label="ملخص المنصة">
        <Stat icon="members" label={`العملاء المسجلون · +${users.lastWeek} هذا الأسبوع`} value={users.total} />
        <Stat icon="shield" tone="emerald" label="مشتركون (مفعّل دائم)" value={subscribers} />
        <Stat icon="stores" tone="sky" label={`في التجربة · ${expiredCount} انتهت`} value={trialCount} />
        <Stat icon="history" label="متاجر نشطة آخر 7 أيام" value={activeWeek} />
      </StatStrip>
      <Card title="الفترة التجريبية" icon="history" description="كل متجر جديد يبدأ بتجربة كاملة الميزات؛ بعد انتهائها يُغلق الموقع للعميل برسالة «تواصل مع الدعم» (البيانات محفوظة) حتى تفعّله">
        <ActionForm action={trialSettingsAction} submitLabel="احفظ" resetOnSuccess={false} className="flex flex-wrap items-end gap-4">
          <Field label="مدة التجربة (أيام)">
            <input name="days" type="number" min={1} max={365} defaultValue={trial.days} className={`${inputClass} ltr-value w-28`} />
          </Field>
          <label className="flex items-center gap-2 pb-2 text-sm">
            <input type="checkbox" name="enforced" defaultChecked={trial.enforced} className="accent-brand-500" />
            فرض حد التجربة (أزل العلامة لإلغائه لكل المتاجر)
          </label>
        </ActionForm>
        <p className="text-xs text-ink-500">
          متاجر في التجربة: {all.filter((t) => t.plan === "trial").length} · انتهت: {all.filter((t) => trialOf(t).expired).length} · مفعّلة دائماً: {all.filter((t) => t.plan !== "trial").length}
        </p>
      </Card>
      <Notice tone="info" title="كيف تعمل">
        كل الميزات مفعّلة افتراضياً لكل متجر جديد. القفل يُخفي الميزة من واجهة المتجر، والميزات ذات المستندات تُرفض أيضاً داخل قاعدة البيانات.
        كل تغيير يُسجَّل في سجل تدقيق المتجر.
      </Notice>
      <form method="get" role="search" className="flex flex-wrap items-center gap-2">
        <input name="q" type="search" defaultValue={q} placeholder="ابحث باسم المتجر أو بريد العميل" aria-label="بحث في المتاجر" className={`${inputClass} max-w-sm`} />
        <button className={btn("primary", "sm")}>بحث</button>
        <span className="text-xs text-ink-500">
          يُعرض {tenants.length} من {matching.length}
        </span>
      </form>
      {tenants.map((t) => (
        <Card
          key={t.id}
          title={t.name}
          description={`${t.ownerName ?? "—"} · ${t.members} عضواً · ${t.variants} صنفاً · ${t.movements} حركة · أُنشئ ${formatDate(t.createdAt)} · آخر نشاط ${t.lastActivityAt ? formatDate(t.lastActivityAt) : "لم يبدأ بعد"}`}
          action={
            <span className="flex items-center gap-2">
              {t.ownerEmails.map((e) => (
                <a key={e} href={`mailto:${e}`} dir="ltr" className="ltr-value text-xs text-brand-600 underline-offset-2 hover:underline">{e}</a>
              ))}
              <Code muted>{t.slug}</Code>
              <Badge tone={trialOf(t).tone} dot>{trialOf(t).label}</Badge>
              {t.disabled.length === 0 ? <Badge tone="emerald" dot>كل الميزات</Badge> : <Badge tone="amber" dot>{t.disabled.length} مقفلة</Badge>}
            </span>
          }
        >
          <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-canvas px-3 py-2.5" aria-label={`الفترة التجريبية لـ ${t.name}`}>
            <span className="text-xs font-medium text-ink-600">التجربة:</span>
            {t.plan === "trial" ? (
              <>
                <ActionButton action={trialAction} fields={{ tenantId: t.id, action: "extend" }} label={`تمديد ${trial.days} أيام`} size="xs" />
                <ActionButton action={trialAction} fields={{ tenantId: t.id, action: "make_permanent" }} label="تفعيل دائم (إلغاء الحد)" variant="primary" size="xs" confirm={`تفعيل «${t.name}» دائماً بلا حد تجربة؟`} />
                {!trialOf(t).expired ? <ActionButton action={trialAction} fields={{ tenantId: t.id, action: "end_now" }} label="إنهاء الآن" variant="danger" size="xs" confirm={`إنهاء تجربة «${t.name}» الآن؟ يُغلق الموقع على العميل فوراً.`} /> : null}
              </>
            ) : (
              <ActionButton action={trialAction} fields={{ tenantId: t.id, action: "back_to_trial" }} label="إعادته للتجربة" variant="danger" size="xs" confirm={`إعادة «${t.name}» إلى التجربة لمدة ${trial.days} أيام؟`} />
            )}
          </div>
          <div className="flex items-center gap-3">
            <Avatar name={t.name} />
            <p className="text-xs text-ink-500">اضغط أي ميزة لقفلها أو فتحها لهذا المتجر.</p>
          </div>
          <TenantFeatureToggles tenantId={t.id} features={TOGGLES} disabled={t.disabled} />
        </Card>
      ))}
    </div>
  );
}

export default function AdminPage({ searchParams }: { searchParams: Search }) {
  return (
    <div className="space-y-6">
      <PageHeader
        icon="setup"
        title="إدارة المنصة"
        description="كل متاجر العملاء في مكان واحد: التجربة، الميزات، والتواصل مع المالك."
        actions={<Link href="/admin/customers" className={btn("secondary", "sm")}>كل العملاء</Link>}
      />
      <Suspense fallback={<Loading variant="list" />}>
        <AdminContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
