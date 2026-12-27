import { TERMS } from "@/core/edition";
import type { Metadata } from "next";
import { Suspense } from "react";
import { listAuditEvents } from "@/core/services/analytics";
import { WAREHOUSE_TZ } from "@/core/time";
import { hasRole, listMembers } from "@/core/services/memberships";
import { getFeatures, requireStore } from "@/server/auth/session";
import { AuditFeed } from "@/components/wms/AuditFeed";
import { Card, Loading, Notice, PageHeader } from "@/components/ui/layout";
import { FeatureLocked } from "@/components/wms/common";

export const metadata: Metadata = { title: "سجل التدقيق" };

async function AuditContent() {
  const ctx = await requireStore();
  if (!(await getFeatures()).has("audit_log")) return <FeatureLocked feature="audit_log" />;
  if (!hasRole(ctx.role, "manager")) return <Notice tone="warning">سجل التدقيق للمالك والمدير فقط.</Notice>;
  const [events, members] = await Promise.all([listAuditEvents(ctx.db, ctx.tenant.id, { limit: 120 }), listMembers(ctx.db, ctx.tenant.id)]);
  const names = Object.fromEntries(members.map((m) => [m.userId, m.name]));
  return (
    <Card title={`كل تغيير في ${TERMS.thePlace}`} icon="history" description="يُكتب وحده مع كل عملية، ولا يستطيع أحد تعديله أو حذفه">
      <AuditFeed initial={events} names={names} timeZone={WAREHOUSE_TZ} />
    </Card>
  );
}

export default function AuditPage() {
  return (
    <div className="space-y-6">
      <PageHeader icon="history" title="سجل النشاط والتدقيق" description="من فعل ماذا ومتى: الحركات، الحجر، الحجوزات، المستندات، والأعضاء — لحظة بلحظة." />
      <Suspense fallback={<Loading variant="table" />}>
        <AuditContent />
      </Suspense>
    </div>
  );
}
