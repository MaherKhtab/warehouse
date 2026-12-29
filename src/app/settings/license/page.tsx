import type { Metadata } from "next";
import { DESKTOP, TERMS } from "@/core/edition";
import { DesktopSettings } from "@/components/desktop/DesktopLicense";
import { Suspense } from "react";
import { SUBSCRIPTION_LABELS, getLicenseState } from "@/core/services/license";
import { LicenseStatusCard } from "@/components/license/LicenseStatusCard";
import { Badge, type Tone } from "@/components/ui/kit";
import { Card, Loading, PageHeader } from "@/components/ui/layout";
import { formatDate } from "@/components/wms/common";
import { requireStore } from "@/server/auth/session";
import type { SubscriptionStatus } from "@/core/license/certificate";

export const metadata: Metadata = { title: "الاشتراك والترخيص" };

const STATUS_TONE: Readonly<Record<SubscriptionStatus, Tone>> = { active: "emerald", trial: "sky", suspended: "rose", expired: "amber" };

async function LicenseContent() {
  const ctx = await requireStore();
  if (DESKTOP) return <DesktopSettings owner={ctx.role === "owner"} />;
  const st = await getLicenseState(ctx.db, ctx.tenant.id);
  return (
    <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
      <Card title="ترخيص هذا الجهاز" icon="shield" description="يسمح بالعمل دون إنترنت حتى 35 يوماً، ويُفحص على الجهاز قبل كل عملية">
        <LicenseStatusCard userId={ctx.user.id} tenantId={ctx.tenant.id} />
      </Card>
      <Card title={`اشتراك ${ctx.tenant.name}`} icon="history" description="الحالة كما يراها الخادم الآن">
        {st ? (
          <dl className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-ink-600">الحالة</dt>
              <dd>
                <Badge tone={STATUS_TONE[st.status]} dot>
                  {SUBSCRIPTION_LABELS[st.status]}
                </Badge>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-ink-600">ينتهي الاشتراك الحالي</dt>
              <dd className="font-medium text-ink-900">{formatDate(st.expiresAt)}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-ink-600">الأيام المتبقية في الاشتراك</dt>
              <dd className="ltr-value font-medium text-ink-900">{st.daysLeft}</dd>
            </div>
          </dl>
        ) : null}
        <p className="text-xs leading-relaxed text-ink-500">
          كل اتصال ناجح يجدد ترخيص الجهاز تلقائياً لـ 35 يوماً (أو حتى نهاية الاشتراك أيهما أقرب). إن انقطع الإنترنت أكثر من ذلك يُقفل
          الجهاز حتى تتصل — دون حذف أي حركة محفوظة عليه.
        </p>
      </Card>
    </div>
  );
}

export default function LicenseSettingsPage() {
  return (
    <div className="space-y-6">
      <PageHeader icon="shield" title={DESKTOP ? "النسخ الاحتياطي والاشتراك" : "الاشتراك والترخيص"} description={DESKTOP ? undefined : `كم يوماً متبقياً للعمل دون اتصال على هذا الجهاز، وحالة اشتراك ${TERMS.thePlace} الشهري.`} />
      <Suspense fallback={<Loading variant="split" />}>
        <LicenseContent />
      </Suspense>
    </div>
  );
}
