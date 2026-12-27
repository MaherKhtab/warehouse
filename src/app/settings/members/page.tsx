import { count } from "@/lib/arabic";
import { DESKTOP, TERMS } from "@/core/edition";
import type { Metadata } from "next";
import { SimpleGuide } from "@/components/ui/SimpleGuide";
import { Suspense } from "react";
import { ROLE_LABELS, listMembers, type MemberRole } from "@/core/services/memberships";
import { Avatar, Badge, type Tone } from "@/components/ui/kit";
import { AddMemberForm, MemberRowActions } from "@/components/members/MemberForms";
import { Card, Loading, PageHeader } from "@/components/ui/layout";
import { requireStore } from "@/server/auth/session";

export const metadata: Metadata = { title: `أعضاء ${TERMS.thePlace}` };

const ROLE_HELP: readonly { role: MemberRole; text: string }[] = [
  { role: "owner", text: "كل شيء: الأعضاء، الكتالوج، المواقع، المخزون." },
  { role: "manager", text: "الكتالوج والمواقع والحركات، وعكس الحركات." },
  { role: "staff", text: "تسجيل الحركات والجرد، وقراءة الكتالوج والمواقع." },
];

const ROLE_TONE: Record<MemberRole, Tone> = { owner: "brand", manager: "sky", staff: "neutral" };

async function MembersContent() {
  const ctx = await requireStore();
  const members = await listMembers(ctx.db, ctx.tenant.id);
  const isOwner = ctx.role === "owner";
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem] [&>*]:min-w-0">
      <Card title={`فريق ${ctx.tenant.name}`} icon="members" description={`${count(members.length, "member")} · الدور يحدد ما يراه كل عضو ويفعله`}>
        <ul className="-mx-5 divide-y divide-ink-900/5 border-t border-ink-900/5 text-sm">
          {members.map((m) => (
            <li key={m.userId} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
              <div className="flex min-w-0 items-center gap-3">
                <Avatar name={m.name} />
                <div className="min-w-0">
                  <p className="flex items-center gap-2 font-medium text-ink-900">
                    <span className="truncate">{m.name}</span>
                    {m.userId === ctx.user.id ? <Badge>أنت</Badge> : null}
                  </p>
                  <p className="ltr-value truncate text-xs text-ink-500">{m.email}</p>
                </div>
              </div>
              {isOwner && m.userId !== ctx.user.id ? (
                <MemberRowActions userId={m.userId} role={m.role} label={m.name} />
              ) : (
                <Badge tone={ROLE_TONE[m.role]} dot>
                  {ROLE_LABELS[m.role]}
                </Badge>
              )}
            </li>
          ))}
        </ul>
      </Card>
      <div className="space-y-6">
        {isOwner && !DESKTOP ? (
          <Card title="إضافة عضو" icon="plus">
            <AddMemberForm />
          </Card>
        ) : null}
        <Card title="الأدوار والصلاحيات" icon="shield" description="مفروضة في قاعدة البيانات، لا في الواجهة فقط">
          <dl className="space-y-3 text-sm">
            {ROLE_HELP.map(({ role, text }) => (
              <div key={role} className="flex items-start gap-3">
                <dt className="shrink-0">
                  <Badge tone={ROLE_TONE[role]} dot>
                    {ROLE_LABELS[role]}
                  </Badge>
                </dt>
                <dd className="text-ink-600">{text}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>
    </div>
  );
}

export default function MembersPage() {
  return (
    <div className="space-y-6">
      <PageHeader icon="members" title="الفريق" description="أضف موظفيك بأدوار واضحة: مالك، مدير، وموظف مخزن." />
      <Suspense fallback={null}>
        <SimpleGuide page="members" />
      </Suspense>
      <Suspense fallback={<Loading />}>
        <MembersContent />
      </Suspense>
    </div>
  );
}
