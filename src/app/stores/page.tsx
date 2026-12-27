import { SectionSwitch } from "@/components/shell/SectionSwitch";
import { TERMS } from "@/core/edition";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Avatar, Badge, Code } from "@/components/ui/kit";
import { ROLE_LABELS, listUserStores } from "@/core/services/memberships";
import { Card, EmptyState, Loading, PageHeader } from "@/components/ui/layout";
import { selectStoreAction } from "@/server/actions/stores";
import { redirect } from "next/navigation";
import { getStoreContext, isPlatformAdmin, requireUser } from "@/server/auth/session";
import { getDatabase } from "@/server/db";
import { btn } from "@/components/ui/styles";
import { supportLink } from "@/server/support";

export const metadata: Metadata = { title: TERMS.myPlaces };

/** المتاجر التي ينتمي إليها المستخدم (RLS: عضوياته فقط). */
async function StoreList() {
  const session = await requireUser();
  const [stores, activeCtx] = await Promise.all([listUserStores(await getDatabase(), session.user.id), getStoreContext()]);
  if (stores.length === 0) return <EmptyState icon="stores">حسابك جاهز، وليس فيه أي {TERMS.place} بعد. إن كنت موظفاً فاطلب من صاحب {TERMS.thePlace} أن يضيفك ببريدك، وإلا فتواصل مع كايروس لتفتح لك {TERMS.yourPlace}.</EmptyState>;
  return (
    <ul className="space-y-2.5">
      {stores.map(({ tenant, role }) => {
        const active = activeCtx?.tenant.id === tenant.id;
        return (
          <li
            key={tenant.id}
            className={`spot-lift flex flex-wrap items-center justify-between gap-3 rounded-2xl p-3.5 ring-1 transition-colors ${
              active ? "bg-brand-400/[0.08] ring-brand-400/50" : "bg-canvas/60 ring-ink-900/5 hover:ring-ink-900/15"
            }`}
          >
            <div className="flex min-w-0 items-center gap-3">
              <Avatar name={tenant.name} />
              <div className="min-w-0">
                <p className="truncate font-medium text-ink-900">{tenant.name}</p>
                <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-ink-500">
                  <Code muted>{tenant.slug}</Code>
                  <Badge>{ROLE_LABELS[role]}</Badge>
                </p>
              </div>
            </div>
            {active ? (
              <Badge tone="emerald" dot>
                {TERMS.thePlace} النشط
              </Badge>
            ) : (
              <form action={selectStoreAction}>
                <input type="hidden" name="tenantId" value={tenant.id} />
                <button className={btn("primary", "sm")}>فتح</button>
              </form>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** مدير المنصة لا يملك مستودعات: صفحة «مستودعاتي» تحوّله إلى لوحة الإدارة. */
async function AdminRedirect() {
  if (await isPlatformAdmin()) redirect("/admin");
  return null;
}

export default function StoresPage() {
  const ask = supportLink(`مرحباً، أحتاج ${TERMS.placeAcc} آخر على حسابي.`);
  return (
    <div className="space-y-6">
      <Suspense fallback={null}>
        <AdminRedirect />
      </Suspense>
      <PageHeader
        icon="stores"
        title={TERMS.myPlaces}
        description={`${TERMS.thePlace} النشط محفوظ في جلستك على الخادم، ويُتحقق من عضويتك فيه داخل قاعدة البيانات مع كل عملية.`}
      />
      <SectionSwitch />
        <Card title={`${TERMS.places} التي أنتمي إليها`} icon="stores">
          <Suspense fallback={<Loading variant="lines" />}>
            <StoreList />
          </Suspense>
        </Card>
        {ask ? <p className="text-sm text-ink-600">تحتاج {TERMS.placeAcc} آخر؟ <a href={ask} target="_blank" rel="noreferrer" className="font-medium text-ink-900 underline">اطلبه من كايروس</a>.</p> : null}
    </div>
  );
}
