import { EDITION, TERMS } from "@/core/edition";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Avatar, Badge, Code } from "@/components/ui/kit";
import { ROLE_LABELS, listUserStores } from "@/core/services/memberships";
import { StoreForm } from "@/components/stores/StoreForm";
import { Card, EmptyState, Loading, PageHeader } from "@/components/ui/layout";
import { selectStoreAction } from "@/server/actions/stores";
import { redirect } from "next/navigation";
import { getStoreContext, isPlatformAdmin, requireUser } from "@/server/auth/session";
import { getDatabase } from "@/server/db";
import { btn } from "@/components/ui/styles";
import { Icon, type IconName } from "@/components/shell/icons";

export const metadata: Metadata = { title: TERMS.myPlaces };

/** المتاجر التي ينتمي إليها المستخدم (RLS: عضوياته فقط). */
async function StoreList() {
  const session = await requireUser();
  const [stores, activeCtx] = await Promise.all([listUserStores(await getDatabase(), session.user.id), getStoreContext()]);
  if (stores.length === 0) return <EmptyState icon="stores">لست عضواً في أي {TERMS.place} بعد. أنشئ {TERMS.yourPlace} الأول، أو اطلب من مالك {TERMS.place} إضافتك.</EmptyState>;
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

const STEPS: readonly { icon: IconName; title: string; text: string }[] = [
  { icon: "plus", title: `أنشئ ${TERMS.yourPlace}`, text: "اسم ومعرّف فقط — وتصبح مالكه." },
  { icon: "box", title: "ابدأ ببيانات جاهزة", text: EDITION.id === "homeware" ? "صالة عرض وأطقم وأجهزة وحركات وحجوزات حية، لتجرّب كل ميزة فوراً." : "رفوف وأصناف وحركات وطلبات حية، لتجرّب كل ميزة فوراً." },
  EDITION.id === "accounting"
    ? { icon: "receipt", title: "بِع وراقب أرباحك", text: "من نقطة البيع إلى الصندوق والتقارير: كل رقم من الدفاتر نفسها." }
    : { icon: "tower", title: "شاهده يعمل", text: "من برج المراقبة: كل محطة وكل طرد رقم حقيقي من الدفتر." },
];

/** ترحيب أول مرة: يظهر فقط لمن لا ينتمي لأي مستودع بعد. */
async function FirstRun() {
  const session = await requireUser();
  const stores = await listUserStores(await getDatabase(), session.user.id);
  if (stores.length > 0) return null;
  return (
    <section aria-label="ابدأ في ثلاث خطوات" className="relative overflow-hidden rounded-3xl bg-ink-950 p-6 text-white shadow-lift ring-1 ring-white/5 sm:p-7">
      <div aria-hidden="true" className="dock-floor pointer-events-none absolute inset-0 opacity-50" />
      <div aria-hidden="true" className="pointer-events-none absolute -top-24 end-[-4rem] size-72 rounded-full bg-brand-400/20 blur-3xl" />
      <div className="relative space-y-5">
        <p className="headline text-xl font-bold">
          <span>أهلاً {session.user.name.trim().split(/\s+/)[0]}،</span> <span className="text-brand-300">{TERMS.yourPlace} جاهز خلال ثوانٍ.</span>
        </p>
        <ol className="stagger grid gap-3 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="flex gap-3 rounded-2xl bg-white/[0.05] p-4 ring-1 ring-white/10">
              <span className="relative flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-400 text-ink-950">
                <Icon name={s.icon} className="size-5" />
                <span className="absolute -end-1.5 -top-1.5 flex size-5 items-center justify-center rounded-full bg-white text-[10px] font-bold text-ink-950">{i + 1}</span>
              </span>
              <span>
                <span className="block text-sm font-semibold">{s.title}</span>
                <span className="block text-xs leading-relaxed text-ink-300">{s.text}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** مدير المنصة لا يملك مستودعات: صفحة «مستودعاتي» تحوّله إلى لوحة الإدارة. */
async function AdminRedirect() {
  if (await isPlatformAdmin()) redirect("/admin");
  return null;
}

export default function StoresPage() {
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
      <Suspense fallback={null}>
        <FirstRun />
      </Suspense>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={`${TERMS.places} التي أنتمي إليها`} icon="stores">
          <Suspense fallback={<Loading variant="lines" />}>
            <StoreList />
          </Suspense>
        </Card>
        <Card title={`${TERMS.place} جديد`} icon="plus" description="ستكون مالكه، ويمكنك تعبئته ببيانات تجريبية جاهزة">
          <StoreForm />
        </Card>
      </div>
    </div>
  );
}
