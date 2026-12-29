import { More } from "@/components/ui/More";
import { count } from "@/lib/arabic";
import { DESKTOP, PLAIN } from "@/core/edition";
import type { Metadata } from "next";
import { SimpleGuide } from "@/components/ui/SimpleGuide";
import Link from "next/link";
import { Suspense } from "react";
import { listStockableVariants } from "@/core/services/catalog";
import { getStockOnHand, listLowStock, listMovements, verifyLedger, type StockOnHand } from "@/core/services/inventory";
import { listLocations } from "@/core/services/locations";
import { LowStockAlert } from "@/components/stock/LowStockAlert";
import { MovementForm, type MovementInitial } from "@/components/stock/MovementForm";
import { OutboxPanel } from "@/components/offline/OutboxPanel";
import { ReverseButton } from "@/components/stock/ReverseButton";
import { Card, EmptyState, Loading, PageHeader } from "@/components/ui/layout";
import { Badge, Code, Qty, Stat, StatStrip, formatQty, table, stackRows } from "@/components/ui/kit";
import { ListFilter } from "@/components/ui/ListFilter";
import { Icon } from "@/components/shell/icons";
import { MOVEMENT_META } from "@/components/stock/movement-meta";
import { requireStore } from "@/server/auth/session";
import { requestTime } from "@/server/clock";
import { WAREHOUSE_TZ } from "@/core/time";
import { formatDateTime } from "@/lib/format";
import { hasRole } from "@/core/services/memberships";
import { btn } from "@/components/ui/styles";

export const metadata: Metadata = { title: "المخزون" };

type Search = Promise<Record<string, string | string[] | undefined>>;
const MOVEMENT_KINDS = ["receipt", "issue", "transfer", "count", "return_in"] as const;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** ?receive=<نسخة>&qty=<كمية>&loc=<موقع> من زر "استلام" في تنبيه النقص. القيم تُتحقق قبل الاستخدام. */
function initialFrom(sp: Record<string, string | string[] | undefined>): MovementInitial | undefined {
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const variantId = one("receive");
  // ?kind=… من أزرار «ماذا أفعل الآن؟» في الرئيسية: يفتح النموذج على نوع الحركة مباشرة
  const kind = one("kind");
  if (!variantId && kind && (MOVEMENT_KINDS as readonly string[]).includes(kind)) return { kind: kind as MovementInitial["kind"] };
  if (!variantId || !UUID_RE.test(variantId)) return undefined;
  const qty = one("qty");
  const loc = one("loc");
  return {
    kind: "receipt",
    variantId,
    quantity: qty && /^\d+(\.\d{1,4})?$/.test(qty) && Number(qty) > 0 ? qty : undefined,
    locationId: loc && UUID_RE.test(loc) ? loc : undefined,
  };
}

const ACTION_LINK = btn("secondary", "sm");
const rowKey = (r: StockOnHand) => `${r.locationId}-${r.variantId}-${r.lotCode ?? ""}-${r.serialNumber ?? ""}`;
const HISTORY_SHORT = 15;
const HISTORY_FULL = 100;

/** الرصيد مجمّعاً حسب الموقع (المسار مرتب من الخدمة). */
function groupByLocation(rows: readonly StockOnHand[]) {
  const groups: { path: string; rows: StockOnHand[] }[] = [];
  for (const r of rows) {
    const last = groups.at(-1);
    if (last && last.path === r.locationPath) last.rows.push(r);
    else groups.push({ path: r.locationPath, rows: [r] });
  }
  return groups;
}

async function StockContent({ searchParams }: { searchParams: Search }) {
  const ctx = await requireStore();
  const tenant = ctx.tenant;
  const canManage = hasRole(ctx.role, "manager");
  const db = ctx.db;
  const sp = await searchParams;
  const initial = initialFrom(sp);
  const fullHistory = sp.history === "all";
  const [variants, locations, onHand, movements, discrepancies, lowStock] = await Promise.all([
    listStockableVariants(db, tenant.id),
    listLocations(db, tenant.id),
    getStockOnHand(db, tenant.id),
    listMovements(db, tenant.id, { limit: fullHistory ? HISTORY_FULL : HISTORY_SHORT + 1 }),
    verifyLedger(db, tenant.id),
    listLowStock(db, tenant.id),
  ]);
  const physical = locations.filter((l) => !l.isVirtual).map((l) => ({ id: l.id, path: l.path, name: l.name, code: l.code }));
  const nameOf = new Map(locations.map((l) => [l.path, l.name]));
  const skuOf = new Map(variants.map((v) => [v.id, v]));
  const tracked = onHand.some((r) => r.lotCode || r.serialNumber || r.expiresOn);
  const totalUnits = onHand.reduce((sum, r) => sum + Number(r.quantity), 0);
  const balanced = discrepancies.length === 0;
  const shownMovements = fullHistory ? movements : movements.slice(0, HISTORY_SHORT);
  const hasMore = !fullHistory && movements.length > HISTORY_SHORT;
  // الحركات المسجلة خلال آخر 90 ثانية تحمل شارة «جديد» (تأكيد بصري بعد الحفظ أو المزامنة)
  const freshSince = requestTime() - 90_000;

  const movementCard = (
        <Card title={PLAIN ? "سجّل بضاعة دخلت أو خرجت" : "حركة جديدة"} icon="scan" description={PLAIN ? "البيع والشراء بالفواتير يُسجَّلان وحدهما، فلا تكررهما هنا" : DESKTOP ? "بالكتابة أو المسح أو الكاميرا" : "بالمسح أو الكاميرا أو الصوت، وتُحفظ دون اتصال"} id="movement-form" className="max-lg:order-first lg:sticky lg:top-20 lg:self-start">
          <MovementForm
            key={initial ? `${initial.kind ?? ""}-${initial.variantId ?? ""}-${initial.quantity ?? ""}` : "blank"}
            variants={variants}
            locations={physical}
            userId={ctx.user.id}
            tenantId={tenant.id}
            initial={initial}
          />
        </Card>
  );
  const historyCard = (
      <Card
        title={fullHistory ? `سجل الحركات (آخر ${HISTORY_FULL})` : "آخر الحركات"}
        icon="history"
        description={PLAIN ? "أخطأت؟ زر «عكس» يلغي الحركة" : "الحركات لا تُعدَّل ولا تُحذف؛ التصحيح بحركة عكسية تبقى في السجل"}
        action={
          fullHistory ? (
            <Link href="/stock" className="text-sm font-medium text-ink-700 hover:text-ink-900">
              عرض أقل
            </Link>
          ) : hasMore ? (
            <Link href="/stock?history=all#history" className="text-sm font-medium text-ink-700 hover:text-ink-900">
              السجل الكامل ←
            </Link>
          ) : null
        }
        id="history"
      >
        {shownMovements.length === 0 ? (
          <EmptyState icon="history">لا توجد حركات.</EmptyState>
        ) : (
          <div className={table.wrap}>
            <table className={`stack-table ${table.table}`}>
              <thead className={table.head}>
                <tr>
                  <th scope="col" className={table.th}>الوقت</th>
                  <th scope="col" className={table.th}>النوع</th>
                  <th scope="col" className={table.th}>الصنف</th>
                  {PLAIN ? null : <th scope="col" className={table.th}>من ← إلى</th>}
                  <th scope="col" className={`${table.th} text-end`}>الكمية</th>
                  <th scope="col" className={table.th}>المرجع</th>
                  <th scope="col" className={table.th}>
                    <span className="sr-only">إجراء</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {stackRows(shownMovements.map((m) => {
                  const meta = MOVEMENT_META[m.type];
                  return (
                    <tr key={m.id} className={`${table.row} ${m.reversed ? "opacity-50" : ""}`}>
                      <td className={`${table.td} whitespace-nowrap text-xs text-ink-500`}>{formatDateTime(m.occurredAt, WAREHOUSE_TZ)}</td>
                      <td className={table.td}>
                        <Badge tone={meta.tone} dot>
                          {meta.label}
                        </Badge>
                        {m.reversed ? <span className="ms-1.5 text-[11px] text-ink-500">(معكوسة)</span> : null}
                        {m.occurredAt.getTime() >= freshSince ? (
                          <span className="pop-in ms-1.5 inline-block">
                            <Badge tone="brand">جديد</Badge>
                          </span>
                        ) : null}
                      </td>
                      <td className={table.td}>
                        <span className="block leading-snug text-ink-900">{skuOf.get(m.variantId)?.fullName ?? m.sku}</span>
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="ltr-value text-xs text-ink-500">{m.sku}</span>
                          {m.serialNumber ? <Badge tone="sky">#{m.serialNumber}</Badge> : m.lotCode ? <Badge tone="violet">{m.lotCode}</Badge> : null}
                        </span>
                      </td>
                      {PLAIN ? null : (
                        <td className={`${table.td} whitespace-nowrap text-xs`}>
                          <span className="inline-flex items-center gap-1.5">
                            <Code muted>{m.fromPath}</Code>
                            <Icon name="arrow" className="size-3.5 text-ink-400 ltr:rotate-180" />
                            <Code>{m.toPath}</Code>
                          </span>
                        </td>
                      )}
                      <td className={`${table.td} text-end font-semibold`}>
                        <Qty value={m.quantity} />
                      </td>
                      <td className={`${table.td} text-xs text-ink-600`}>{m.reference ?? "—"}</td>
                      <td className={`${table.td} text-end`}>
                        {canManage && !m.reversed && m.type !== "reversal" && !m.operationId ? <ReverseButton movementId={m.id} /> : null}
                      </td>
                    </tr>
                  );
                }), ["الوقت", "النوع", "الصنف", ...(PLAIN ? [] : ["من ← إلى"]), "الكمية", "المرجع", ""])}
              </tbody>
            </table>
          </div>
        )}
      </Card>
  );

  return (
    <div className="space-y-6">
      <StatStrip label="ملخص المخزون">
        {PLAIN ? null : <Stat icon="box" label="إجمالي الوحدات" value={formatQty(totalUnits)} hint={count(onHand.length, "stockCard")} />}
        <Stat icon="catalog" label={PLAIN ? "أصناف متوفرة" : "أصناف بها رصيد"} value={new Set(onHand.map((r) => r.variantId)).size} hint={`من أصل ${variants.length}`} />
        <Stat
          icon="tag"
          tone={lowStock.length ? "amber" : "emerald"}
          label={PLAIN ? "قاربت على النفاد" : "تحت حد إعادة الطلب"}
          value={lowStock.length}
          hint={lowStock.length ? "تحتاج توريداً" : "كل الأصناف فوق الحد"}
        />
        {PLAIN ? null : <Stat
          icon="shield"
          tone={balanced ? "emerald" : "rose"}
          label="الدفتر"
          value={balanced ? "متوازن" : count(discrepancies.length, "difference")}
          hint={balanced ? "الأرصدة = مجموع الحركات" : "يحتاج تدقيقاً"}
        />}
      </StatStrip>

      <LowStockAlert rows={lowStock} />

      <div className={`grid gap-6 [&>*]:min-w-0 ${PLAIN ? "" : "lg:grid-cols-[1fr_26rem]"}`}>
        <Card title={PLAIN ? "ماذا بقي عندك" : "الرصيد الحالي"} icon="locations" description={PLAIN ? undefined : "مجمّعاً حسب الموقع، محسوباً من دفتر الحركات"}>
          {onHand.length === 0 ? (
            <EmptyState icon="box">{PLAIN ? "لم تُدخل كميات بعد. سجّل فاتورة شراء، فتظهر الكميات هنا." : "لا يوجد رصيد بعد. سجّل أول استلام."}</EmptyState>
          ) : (
            <ListFilter label="ابحث في الرصيد" placeholder="اسم الصنف أو رمزه أو الموقع" entries={onHand.map((r) => { const v = skuOf.get(r.variantId); return { key: rowKey(r), name: v?.fullName ?? "", codes: [v?.sku, v?.barcode, r.serialNumber, r.lotCode], extra: [nameOf.get(r.locationPath)] }; })}>
            <div className={`${table.wrap} max-h-[42rem] overflow-y-auto overscroll-contain`} tabIndex={0} aria-label="جدول الرصيد (قابل للتمرير)">
              <table className={`stack-table ${table.table}`}>
                <thead className={`${table.head} sticky top-0 z-10 backdrop-blur`}>
                  <tr>
                    <th scope="col" className={table.th}>الصنف</th>
                    {tracked ? <th scope="col" className={table.th}>تشغيلة / تسلسلي</th> : null}
                    {tracked ? <th scope="col" className={table.th}>الصلاحية</th> : null}
                    <th scope="col" className={`${table.th} text-end`}>الكمية</th>
                  </tr>
                </thead>
                {groupByLocation(onHand).map((g) => (
                  <tbody key={g.path} data-group={g.path}>
                    <tr className="bg-canvas/70">
                      <th scope="rowgroup" colSpan={tracked ? 4 : 2} className="px-5 py-2 text-start text-xs font-medium text-ink-600">
                        <span className="inline-flex items-center gap-2">
                          {PLAIN ? null : <Code>{g.path}</Code>}
                          {nameOf.get(g.path)}
                          <span className="text-ink-400">· {g.rows.length}</span>
                        </span>
                      </th>
                    </tr>
                    {stackRows(g.rows.map((r) => {
                      const v = skuOf.get(r.variantId);
                      return (
                        <tr key={rowKey(r)} data-key={rowKey(r)} className={table.row}>
                          <td className={table.td}>
                            <span className="block font-medium leading-snug text-ink-900">{v?.fullName ?? "—"}</span>
                            <span className="ltr-value text-xs text-ink-500">{v?.sku}</span>
                          </td>
                          {tracked ? <td className={`${table.td} text-xs`}>
                            {r.serialNumber ? <Badge tone="sky">#{r.serialNumber}</Badge> : r.lotCode ? <Badge tone="violet">{r.lotCode}</Badge> : <span className="text-ink-400">—</span>}
                          </td> : null}
                          {tracked ? <td className={`${table.td} text-xs text-ink-600`}>
                            <span className="ltr-value">{r.expiresOn ?? "—"}</span>
                          </td> : null}
                          <td className={`${table.td} text-end font-semibold text-ink-900`}>
                            <Qty value={r.quantity} />
                          </td>
                        </tr>
                      );
                    }), tracked ? ["الصنف", "تشغيلة / تسلسلي", "الصلاحية", "الكمية"] : ["الصنف", "الكمية"])}
                  </tbody>
                ))}
              </table>
            </div>
            </ListFilter>
          )}
        </Card>
        {PLAIN ? null : movementCard}
      </div>

      <OutboxPanel userId={ctx.user.id} tenantId={tenant.id} />

      {PLAIN ? (
        <>
          <More card open={Boolean(initial)} label="بضاعة دخلت أو تلفت أو عددتها" hint="البيع والشراء بالفواتير يُسجَّلان وحدهما">{movementCard}</More>
          <More card open={fullHistory} label="سجل ما دخل وما خرج">{historyCard}</More>
        </>
      ) : historyCard}
    </div>
  );
}

export default function StockPage({ searchParams }: { searchParams: Search }) {
  return (
    <div className="space-y-6">
      <PageHeader
        icon="stock"
        title="المخزون"
        description={PLAIN ? undefined : "كل تغيير في الرصيد حركة بقيد مزدوج قابلة للتدقيق. لا تعديل مباشر للأرصدة، والتصحيح بحركة عكسية."}
        actions={PLAIN ? undefined :
          <>
            <a href="/export/stock.csv" download className={ACTION_LINK}>
              <Icon name="download" className="size-4" /> الأرصدة CSV
            </a>
            <a href="/export/movements.csv" download className={ACTION_LINK}>
              <Icon name="download" className="size-4" /> الحركات CSV
            </a>
            <Link href="/reports" className={ACTION_LINK}>
              <Icon name="report" className="size-4" /> تقرير مطبوع
            </Link>
          </>
        }
      />
      <Suspense fallback={null}>
        <SimpleGuide page="stock" />
      </Suspense>
      <Suspense fallback={<Loading variant="stock" />}>
        <StockContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
