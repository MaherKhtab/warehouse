import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { adminListTenantBriefs } from "@/core/services/customization";
import { isPlatformAdmin, requireUser } from "@/server/auth/session";
import { getRuntime } from "@/server/db";
import { Avatar, Badge, Code } from "@/components/ui/kit";
import { Card, EmptyState, Loading, Notice, PageHeader } from "@/components/ui/layout";
import { btn, inputClass } from "@/components/ui/styles";
import { Icon } from "@/components/shell/icons";

export const metadata: Metadata = { title: "تخصيص المتاجر · إدارة المنصة" };
type Search = Promise<Record<string, string | string[] | undefined>>;

async function TenantsContent({ searchParams }: { searchParams: Search }) {
  await requireUser();
  if (!(await isPlatformAdmin())) return <Notice tone="danger" title="غير مصرح">هذه اللوحة لمالك المنصة فقط (PLATFORM_ADMIN_EMAILS).</Notice>;
  const { admin } = await getRuntime();
  if (!admin) return <Notice tone="warning">اتصال الإدارة غير مهيأ: اضبط MIGRATION_DATABASE_URL في الإنتاج.</Notice>;
  const all = await adminListTenantBriefs(admin);
  const raw = (await searchParams).q;
  const q = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  const shown = q ? all.filter((t) => t.name.toLowerCase().includes(q) || t.slug.includes(q)) : all;
  return (
    <div className="space-y-6">
      <form method="get" role="search" className="flex flex-wrap items-center gap-2">
        <input name="q" type="search" defaultValue={q} placeholder="ابحث باسم المتجر أو رمزه" aria-label="بحث في المتاجر" className={`${inputClass} max-w-sm`} />
        <button className={btn("primary", "sm")}>بحث</button>
        <span className="text-xs text-ink-500">يُعرض {shown.length} من {all.length}</span>
      </form>
      <Card title="اختر متجراً" icon="stores" description="كل تخصيص يُحفظ لهذا المتجر وحده، ولا يراه أي عميل آخر">
        {shown.length === 0 ? (
          <EmptyState icon="stores">{q ? "لا نتائج لهذا البحث." : "لا توجد متاجر بعد."}</EmptyState>
        ) : (
          <ul className="-mx-5 divide-y divide-ink-900/5 border-t border-ink-900/5">
            {shown.map((t) => (
              <li key={t.id}>
                <Link href={`/admin/tenants/${t.id}`} className="group flex items-center gap-3 px-5 py-3 transition-colors duration-150 hover:bg-brand-400/[0.04]">
                  <Avatar name={t.name} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-ink-900">{t.name}</span>
                    <Code muted>{t.slug}</Code>
                  </span>
                  <span className="flex flex-wrap gap-1.5">
                    {t.disabledFeatures ? <Badge tone="amber">{t.disabledFeatures} ميزة مقفلة</Badge> : null}
                    {t.settings ? <Badge tone="sky">{t.settings} خانة معدّلة</Badge> : null}
                    {t.customFields ? <Badge tone="violet">{t.customFields} خانة مخصصة</Badge> : null}
                    {!t.disabledFeatures && !t.settings && !t.customFields ? <Badge>الافتراضي</Badge> : null}
                  </span>
                  <Icon name="arrow" className="size-4 text-ink-300 ltr:rotate-180" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

export default function AdminTenantsPage({ searchParams }: { searchParams: Search }) {
  return (
    <div className="space-y-6">
      <PageHeader
        icon="setup"
        title="تخصيص المتاجر"
        description="الميزات والخانات لكل عميل على حدة: إظهار وإخفاء، إلزام، تسمية، ترتيب، وخانات مخصصة."
        actions={<Link href="/admin" className={btn("secondary", "sm")}>إدارة المنصة</Link>}
      />
      <Suspense fallback={<Loading variant="list" />}>
        <TenantsContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
