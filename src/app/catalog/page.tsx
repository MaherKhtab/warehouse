import { count } from "@/lib/arabic";
import type { Metadata } from "next";
import { PartIcon } from "@/components/alhadi/PartIcon";
import { FactsLine } from "@/components/ui/FactsLine";
import { SimpleGuide } from "@/components/ui/SimpleGuide";
import Link from "next/link";
import { Suspense } from "react";
import { ALHADI, EDITION, PLAIN, visibleSectors } from "@/core/edition";
import { isPartSection, PART_SECTIONS } from "@/core/parts-sections";
import { PRESETS, isSectorId } from "@/core/presets";
import { listTemplates } from "@/core/services/catalog";
import { getTenantCustomization } from "@/core/services/customization";
import { getPriceFx } from "@/core/services/usd-pricing";
import { CatalogSearch } from "@/components/catalog/CatalogSearch";
import { HomewareCatalog } from "@/components/catalog-board/HomewareCatalog";
import { TemplateForm } from "@/components/catalog/TemplateForm";
import { FxRateBar } from "@/components/pricing/FxRateBar";
import { Card, EmptyState, Loading, PageHeader } from "@/components/ui/layout";
import { Avatar, Badge, formatQty } from "@/components/ui/kit";
import { Icon } from "@/components/shell/icons";
import { btn } from "@/components/ui/styles";
import { requireStore } from "@/server/auth/session";
import { hasRole } from "@/core/services/memberships";

export const metadata: Metadata = { title: "الكتالوج" };

async function CatalogContent({ searchParams }: { searchParams: Promise<{ sector?: string; q?: string; part?: string }> }) {
  const ctx = await requireStore();
  const tenant = ctx.tenant;
  const canManage = hasRole(ctx.role, "manager");
  const sectors = visibleSectors(tenant.sectors);
  const { sector: raw, q: rawQ, part: rawPart } = await searchParams;
  const q = typeof rawQ === "string" ? rawQ.slice(0, 80) : "";
  const sector = isSectorId(raw) && sectors.includes(raw) ? raw : EDITION.showSectorSetup ? undefined : sectors[0];
  const part = ALHADI && isPartSection(rawPart) ? rawPart : null;
  const [all, customization, fx] = await Promise.all([
    listTemplates(ctx.db, tenant.id, { sector, q: q || undefined }),
    getTenantCustomization(ctx.db, tenant.id),
    canManage ? getPriceFx(ctx.db, tenant.id) : null,
  ]);
  const templates = part ? all.filter((t) => t.facts.includes(part)) : all;
  const showSector = sectors.length > 1;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_24rem] [&>*]:min-w-0">
      <Card>
        <CatalogSearch q={q} sector={sector} part={part ?? undefined} />
        {ALHADI ? (
          <nav aria-label="أقسام القطع" className="flex flex-wrap gap-2 text-sm">
            {[null, ...PART_SECTIONS].map((s) => {
              const query = new URLSearchParams({ ...(q ? { q } : {}), ...(s ? { part: s } : {}) }).toString();
              return (
                <Link key={s ?? "all"} href={query ? `/catalog?${query}` : "/catalog"} aria-current={s === part ? "page" : undefined} className={`flex min-h-11 items-center gap-2 rounded-xl px-3 ring-1 ring-ink-900/10 ${s === part ? "bg-gold font-semibold text-night" : "text-ink-700"}`}>
                  {s ? <PartIcon section={s} className="size-4.5" /> : null}{s ?? "الكل"} <span className="ltr-value text-xs opacity-70">{s ? all.filter((t) => t.facts.includes(s)).length : all.length}</span>
                </Link>
              );
            })}
          </nav>
        ) : null}
        {showSector && (
          <nav className="flex gap-2 text-sm">
            <Link href="/catalog" className={!sector ? "font-semibold" : "text-ink-500"}>
              الكل
            </Link>
            {sectors.map((id) => (
              <Link key={id} href={`/catalog?sector=${id}`} className={sector === id ? "font-semibold" : "text-ink-500"}>
                {PRESETS[id].nameAr}
              </Link>
            ))}
          </nav>
        )}
        {templates.length === 0 ? (
          <EmptyState icon="catalog">{part && !q ? `لا أصناف في قسم «${part}» بعد.` : q ? `لا نتائج لـ «${q}».` : "لا توجد أصناف بعد. أضف أول صنف من النموذج."}</EmptyState>
        ) : (
          <>
            <p className="text-xs text-ink-500">
              {count(templates.length, "item")}{PLAIN ? "" : ` · ${count(templates.reduce((n, t) => n + t.variantCount, 0), "variant")}`}{q ? ` · نتائج «${q}»` : ""}
            </p>
            <ul className="-mx-5 divide-y divide-ink-900/5 border-t border-ink-900/5">
              {templates.map((t) => {
                const preset = PRESETS[t.sector];
                const unit = preset.units.find((u) => u.id === t.unit)?.label ?? t.unit;
                return (
                  <li key={t.id}>
                    <Link
                      href={`/catalog/${t.id}`}
                      className="group flex items-center gap-3 px-5 py-3 transition-colors duration-150 hover:bg-brand-400/[0.04]"
                    >
                      {ALHADI && PART_SECTIONS.some((s) => t.facts.includes(s)) ? <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-night text-brand-600"><PartIcon section={PART_SECTIONS.find((s) => t.facts.includes(s))!} /></span> : <Avatar name={t.name} />}
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium leading-snug text-ink-900 sm:truncate">{t.name}</span>
                        <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-ink-500">
                          {t.category ? <span>{t.category}</span> : null}
                          {showSector ? <Badge>{preset.nameAr}</Badge> : null}
                          {t.trackLot ? <Badge tone="violet">تشغيلة وصلاحية</Badge> : null}
                          {t.trackSerial ? <Badge tone="sky">رقم تسلسلي</Badge> : null}
                          {t.isKit ? <Badge tone="brand">طقم</Badge> : null}
                        </span>
                        <FactsLine line={t.facts} />
                      </span>
                      <span className="shrink-0 text-end text-xs text-ink-500">
                        <span className="ltr-value block text-sm font-semibold text-ink-900">{formatQty(t.basePrice)}</span>
                        <span className="block">{t.variantCount > 1 ? count(t.variantCount, "variant") : unit}</span>
                      </span>
                      <Icon name="arrow" className="size-4 text-ink-400 transition-transform duration-200 group-hover:text-ink-700 rtl:group-hover:-translate-x-0.5 ltr:rotate-180" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Card>
      {canManage ? (
        <Card title="صنف جديد" icon="plus" description={PLAIN ? undefined : "بعد الإنشاء تضيف نسخه (عبوة، مقاس، لون) وباركوداتها"} className="lg:sticky lg:top-20 lg:self-start">
          <TemplateForm sectors={sectors} defaultSector={sector ?? sectors[0] ?? tenant.primarySector} customization={customization} fx={fx} />
        </Card>
      ) : null}
    </div>
  );
}

export default function CatalogPage({ searchParams }: { searchParams: Promise<{ sector?: string; q?: string }> }) {
  // «منزلي»: لوحة الأصناف بشجرة التصنيفات والباركود والوحدات والتعديل الجماعي
  if (EDITION.id === "homeware") {
    return (
      <div className="space-y-5">
        <Suspense fallback={null}>
          <FxRateBar />
        </Suspense>
        <Suspense fallback={<Loading variant="table" />}>
          <HomewareCatalog searchParams={searchParams as Promise<Record<string, string | string[] | undefined>>} />
        </Suspense>
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <PageHeader
        icon="catalog"
        title={PLAIN ? "الأصناف" : "الكتالوج"}
        description={PLAIN ? undefined : "الأصناف ونسخها: لكل نسخة رمز وباركود وسعر وحد إعادة طلب."}
        actions={
          <Link href="/catalog/import" className={btn("secondary", "sm")}>
            <Icon name="download" className="size-4" />
            استيراد وتصدير Excel
          </Link>
        }
      />
      <Suspense fallback={null}>
        <SimpleGuide page="catalog" />
      </Suspense>
      {PLAIN ? null : (
        <Suspense fallback={null}>
          <FxRateBar />
        </Suspense>
      )}
      <Suspense fallback={<Loading />}>
        <CatalogContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
