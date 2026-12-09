import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { adminListCustomers } from "@/core/services/features";
import { isMemberRole, ROLE_LABELS } from "@/core/roles";
import { isPlatformAdmin, requireUser } from "@/server/auth/session";
import { getRuntime } from "@/server/db";
import { requestTime } from "@/server/clock";
import { btn, inputClass } from "@/components/ui/styles";
import { Badge, DataTable, Stat, StatStrip, table } from "@/components/ui/kit";
import { Card, EmptyState, Loading, Notice, PageHeader } from "@/components/ui/layout";
import { formatDate } from "@/components/wms/common";

export const metadata: Metadata = { title: "العملاء · إدارة المنصة" };

type Search = Promise<Record<string, string | string[] | undefined>>;
const DAY = 86_400_000;

async function CustomersContent({ searchParams }: { searchParams: Search }) {
  await requireUser();
  if (!(await isPlatformAdmin())) {
    return <Notice tone="danger" title="غير مصرح">هذه الصفحة لمالك المنصة فقط (PLATFORM_ADMIN_EMAILS).</Notice>;
  }
  const { admin } = await getRuntime();
  if (!admin) return <Notice tone="warning">اتصال الإدارة غير مهيأ: اضبط MIGRATION_DATABASE_URL في الإنتاج.</Notice>;

  const all = await adminListCustomers(admin);
  const raw = (await searchParams).q;
  const q = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  const shown = q ? all.filter((c) => c.email.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)) : all;
  const now = requestTime();
  const noStore = all.filter((c) => c.stores.length === 0).length;
  const seenWeek = all.filter((c) => c.lastSeenAt && now - c.lastSeenAt.getTime() < 7 * DAY).length;

  return (
    <div className="space-y-6">
      <StatStrip label="ملخص العملاء">
        <Stat icon="members" label="كل الحسابات" value={all.length} />
        <Stat icon="history" tone="emerald" label="دخلوا آخر 7 أيام" value={seenWeek} />
        <Stat icon="stores" tone={noStore ? "amber" : "emerald"} label="سجّلوا بلا متجر بعد" value={noStore} />
      </StatStrip>

      <form method="get" role="search" className="flex flex-wrap items-center gap-2">
        <input name="q" type="search" defaultValue={q} placeholder="ابحث بالاسم أو البريد" aria-label="بحث في العملاء" className={`${inputClass} max-w-sm`} />
        <button className={btn("primary", "sm")}>بحث</button>
        <span className="text-xs text-ink-500">يُعرض {shown.length} من {all.length}</span>
      </form>

      <Card title="العملاء" icon="members" description="كل من سجّل على المنصة، الأحدث أولاً. للتحكم في متجر عميل (التجربة والميزات) افتح «المتاجر».">
        {shown.length === 0 ? (
          <EmptyState icon="members">{q ? "لا نتائج لهذا البحث. جرّب جزءاً من البريد أو الاسم." : "لا يوجد عملاء بعد. شارك رابط التسجيل وسيظهر كل عميل هنا فور تسجيله."}</EmptyState>
        ) : (
          <DataTable head={["العميل", "البريد", "المتاجر", "سجّل في", "آخر دخول"]} label="قائمة العملاء">
            {shown.map((c) => (
              <tr key={c.id} className={table.row}>
                <td className={`${table.td} font-medium`}>{c.name}</td>
                <td className={table.td}>
                  <a href={`mailto:${c.email}`} dir="ltr" className="ltr-value text-brand-600 underline-offset-2 hover:underline">{c.email}</a>
                </td>
                <td className={table.td}>
                  {c.stores.length === 0 ? (
                    <Badge tone="amber">بلا متجر</Badge>
                  ) : (
                    <span className="flex flex-wrap gap-1.5">
                      {c.stores.map((s, i) => (
                        <Badge key={i} tone={s.plan === "trial" ? "sky" : "emerald"}>
                          {s.name} · {isMemberRole(s.role) ? ROLE_LABELS[s.role] : s.role}
                        </Badge>
                      ))}
                    </span>
                  )}
                </td>
                <td className={`${table.td} whitespace-nowrap`}>{formatDate(c.createdAt)}</td>
                <td className={`${table.td} whitespace-nowrap`}>{c.lastSeenAt ? formatDate(c.lastSeenAt) : "—"}</td>
              </tr>
            ))}
          </DataTable>
        )}
      </Card>
    </div>
  );
}

export default function AdminCustomersPage({ searchParams }: { searchParams: Search }) {
  return (
    <div className="space-y-6">
      <PageHeader
        icon="members"
        title="العملاء"
        description="كل الحسابات المسجلة على المنصة ومتاجرها وآخر دخول."
        actions={<Link href="/admin" className={btn("secondary", "sm")}>المتاجر والتحكم</Link>}
      />
      <Suspense fallback={<Loading variant="list" />}>
        <CustomersContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
