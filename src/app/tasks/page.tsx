import type { Metadata } from "next";
import { Suspense } from "react";
import { listStockableVariants } from "@/core/services/catalog";
import { listLocations } from "@/core/services/locations";
import { hasRole, listMembers } from "@/core/services/memberships";
import {
  getLaborReport,
  listOpenTasks,
  listReplenishmentRules,
  nextTaskFor,
  TASK_LABELS,
  type TaskKind,
  type WarehouseTask,
} from "@/core/services/tasks";
import {
  cancelTaskAction,
  completeTaskAction,
  createMoveTaskAction,
  generateReplenishmentAction,
  setReplenishmentRuleAction,
  startTaskAction,
} from "@/server/actions/enterprise";
import { getFeatures, requireStore } from "@/server/auth/session";
import { ActionButton, ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { Avatar, Badge, Code, DataTable, Qty, Stat, StatStrip, table, type Tone } from "@/components/ui/kit";
import { Card, EmptyState, Loading, Notice, PageHeader } from "@/components/ui/layout";
import { inputClass } from "@/components/ui/styles";
import { FeatureLocked, LocationSelect, VariantSelect } from "@/components/wms/common";

export const metadata: Metadata = { title: "المهام والإنتاجية" };

const KIND_TONE: Record<TaskKind, Tone> = { pick: "brand", putaway: "sky", replenish: "amber", move: "violet", count: "emerald", pack: "brand", load: "rose" };

function Route({ t }: { t: WarehouseTask }) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-sm">
      {t.sku ? <Code muted>{t.sku}</Code> : null}
      {t.fromPath ? <Code>{t.fromPath}</Code> : null}
      {t.toPath ? (
        <>
          <span className="text-ink-400" aria-label="إلى">
            ←
          </span>
          <Code>{t.toPath}</Code>
        </>
      ) : null}
      {t.quantity !== null ? <Qty value={t.quantity} className="font-semibold" /> : null}
      {t.reference ? <span className="text-xs text-ink-500">{t.reference}</span> : null}
    </span>
  );
}

async function TasksContent() {
  const ctx = await requireStore();
  const features = await getFeatures();
  if (!features.has("labor") && !features.has("replenishment")) return <FeatureLocked feature="labor" />;
  const manager = hasRole(ctx.role, "manager");
  const [tasks, next, rules, labor, members, variants, locations] = await Promise.all([
    listOpenTasks(ctx.db, ctx.tenant.id),
    nextTaskFor(ctx.db, ctx.tenant.id, ctx.user.id),
    features.has("replenishment") ? listReplenishmentRules(ctx.db, ctx.tenant.id) : Promise.resolve([]),
    getLaborReport(ctx.db, ctx.tenant.id, 7),
    listMembers(ctx.db, ctx.tenant.id),
    listStockableVariants(ctx.db, ctx.tenant.id),
    listLocations(ctx.db, ctx.tenant.id),
  ]);
  const name = (id: string | null) => (id ? (members.find((m) => m.userId === id)?.name ?? id.slice(0, 8)) : "—");
  const places = locations.filter((l) => !l.isVirtual);
  const maxPerHour = Math.max(1, ...labor.map((l) => l.perHour ?? 0));

  return (
    <div className="space-y-6">
      <StatStrip label="ملخص المهام">
        <Stat icon="tasks" tone="brand" label="مهام مفتوحة" value={tasks.filter((t) => t.status === "open").length} />
        <Stat icon="scan" label="قيد التنفيذ" value={tasks.filter((t) => t.status === "in_progress").length} />
        <Stat icon="box" tone="amber" label="رفوف تحتاج تعبئة" value={rules.filter((r) => r.low).length} />
        <Stat icon="members" tone="emerald" label="عمال نشطون (7 أيام)" value={labor.length} />
      </StatStrip>

      {features.has("labor") ? (
        <section aria-labelledby="next-title" className="overflow-hidden rounded-3xl bg-ink-950 p-5 text-white shadow-lift ring-1 ring-white/5 sm:p-6">
          <h2 id="next-title" className="text-sm text-ink-300">
            مهمتك التالية — الأعلى أولوية ثم الأقرب لآخر مكان عملت فيه
          </h2>
          {next ? (
            <div key={next.id} className="pop-in mt-3 flex flex-wrap items-center gap-4">
              <span className="flex size-14 shrink-0 flex-col items-center justify-center rounded-2xl bg-brand-400 text-ink-950">
                <span className="text-[10px] font-semibold">أولوية</span>
                <span className="text-xl font-bold leading-none">{next.priority}</span>
              </span>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-lg font-semibold">{TASK_LABELS[next.kind]}</p>
                <div className="[&_code]:bg-white/10 [&_code]:text-white">
                  <Route t={next} />
                </div>
                {next.note ? <p className="text-xs text-ink-400">{next.note}</p> : null}
              </div>
              <span className="flex gap-2">
                {next.status === "open" ? <ActionButton action={startTaskAction} fields={{ taskId: next.id }} label="ابدأ" variant="secondary" size="md" /> : null}
                <ActionButton action={completeTaskAction} fields={{ taskId: next.id }} label="أنجزت ✓" variant="brand" size="md" />
              </span>
            </div>
          ) : (
            <p className="mt-3 text-ink-300">لا مهام متاحة لك الآن.</p>
          )}
        </section>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem] [&>*]:min-w-0">
        <div className="space-y-6">
          <Card title="طابور المهام" icon="tasks" description="مهام النقل تنتهي بحركة في الدفتر مرتبطة بالمهمة (مرة واحدة فقط)">
            {tasks.length === 0 ? (
              <EmptyState icon="tasks">الطابور فارغ.</EmptyState>
            ) : (
              <ul className="stagger space-y-2">
                {tasks.map((t) => (
                  <li key={t.id} className={`flex flex-wrap items-center gap-3 rounded-xl px-3 py-2.5 ring-1 ${t.status === "in_progress" ? "bg-brand-400/10 ring-brand-400/40" : "bg-white ring-ink-900/10"}`}>
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-ink-900 text-xs font-bold text-brand-300" title="الأولوية">
                      {t.priority}
                    </span>
                    <Badge tone={KIND_TONE[t.kind]}>{TASK_LABELS[t.kind]}</Badge>
                    <div className="min-w-0 flex-1">
                      <Route t={t} />
                    </div>
                    {t.assignedTo ? (
                      <span className="flex items-center gap-1.5 text-xs text-ink-600">
                        <Avatar name={name(t.assignedTo)} size="sm" /> {name(t.assignedTo)}
                      </span>
                    ) : null}
                    <span className="flex gap-1.5">
                      {t.status === "open" ? <ActionButton action={startTaskAction} fields={{ taskId: t.id }} label="ابدأ" size="xs" /> : null}
                      <ActionButton action={completeTaskAction} fields={{ taskId: t.id }} label="أنجزت" variant="primary" size="xs" />
                      {manager ? <ActionButton action={cancelTaskAction} fields={{ taskId: t.id }} label="إلغاء" variant="ghost" size="xs" confirm="إلغاء هذه المهمة؟" /> : null}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {features.has("labor") ? (
            <Card title="إنتاجية العمال — آخر 7 أيام" icon="members" description="مهام منجزة + سطور تجهيز مؤكدة؛ المعدل لكل ساعة عمل فعلية (من البدء للإنهاء)">
              {labor.length === 0 ? (
                <EmptyState icon="members">لا عمل منجز بعد في هذه الفترة.</EmptyState>
              ) : (
                <DataTable head={["العامل", "مهام", "سطور تجهيز", "وحدات", "متوسط المهمة", "في الساعة"]} label="إنتاجية العمال">
                  {labor.map((l) => (
                    <tr key={l.userId} className={table.row}>
                      <td className={table.td}>
                        <span className="flex items-center gap-2">
                          <Avatar name={name(l.userId)} size="sm" /> {name(l.userId)}
                        </span>
                      </td>
                      <td className={`${table.td} ltr-value tabular-nums`}>{l.tasks}</td>
                      <td className={`${table.td} ltr-value tabular-nums`}>{l.picks}</td>
                      <td className={table.td}>
                        <Qty value={l.units} />
                      </td>
                      <td className={`${table.td} whitespace-nowrap`}>{l.avgMinutes === null ? "—" : `${l.avgMinutes} د`}</td>
                      <td className={`${table.td} min-w-32`}>
                        <span className="flex items-center gap-2">
                          <span className="ltr-value w-10 tabular-nums">{l.perHour ?? "—"}</span>
                          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink-100" aria-hidden="true">
                            <span className="meter-fill block h-full rounded-full bg-brand-400 rtl:origin-right ltr:origin-left" style={{ transform: `scaleX(${(l.perHour ?? 0) / maxPerHour})` }} />
                          </span>
                        </span>
                      </td>
                    </tr>
                  ))}
                </DataTable>
              )}
            </Card>
          ) : null}
        </div>

        <div className="space-y-6 lg:sticky lg:top-20 lg:self-start">
          {features.has("replenishment") ? (
            <Card
              title="إعادة التعبئة"
              icon="box"
              description="حد أدنى/أعلى لكل رف تجهيز؛ التوليد ينقل من الاحتياط بالأقرب انتهاءً"
              action={<ActionButton action={generateReplenishmentAction} fields={{}} label="ولّد المهام" variant="primary" size="xs" />}
            >
              {rules.length === 0 ? (
                <p className="text-sm text-ink-500">لا قواعد بعد.</p>
              ) : (
                <ul className="space-y-2.5">
                  {rules.map((r) => (
                    <li key={r.id} className="space-y-1">
                      <p className="flex items-center gap-2 text-sm">
                        <Code muted>{r.sku}</Code>
                        <Code>{r.pickPath}</Code>
                        {r.low ? <Badge tone={r.openTask ? "sky" : "amber"} dot>{r.openTask ? "مهمة جارية" : "تحت الحد"}</Badge> : null}
                      </p>
                      {/* الشريط: الحالي حتى الأعلى، وعلامة عند الحد الأدنى */}
                      <div className="relative h-2 overflow-hidden rounded-full bg-ink-100">
                        <span
                          className={`meter-fill absolute inset-y-0 start-0 w-full rounded-full rtl:origin-right ltr:origin-left ${r.low ? "bg-amber-500" : "bg-emerald-500"}`}
                          style={{ transform: `scaleX(${Math.min(1, r.current / r.maxQty)})` }}
                        />
                        <span className="absolute inset-y-0 w-0.5 bg-ink-900/60" style={{ insetInlineStart: `${(r.minQty / r.maxQty) * 100}%` }} aria-hidden="true" />
                      </div>
                      <p className="text-xs text-ink-500">
                        الحالي <span className="ltr-value">{r.current}</span> · الأدنى <span className="ltr-value">{r.minQty}</span> · الأعلى <span className="ltr-value">{r.maxQty}</span>
                      </p>
                    </li>
                  ))}
                </ul>
              )}
              {manager ? (
                <ActionForm action={setReplenishmentRuleAction} submitLabel="احفظ القاعدة">
                  <VariantSelect variants={variants} />
                  <LocationSelect locations={places} label="رف التجهيز" />
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="الحد الأدنى">
                      <input name="minQty" required inputMode="decimal" className={`${inputClass} ltr-value`} />
                    </Field>
                    <Field label="الحد الأعلى">
                      <input name="maxQty" required inputMode="decimal" className={`${inputClass} ltr-value`} />
                    </Field>
                  </div>
                </ActionForm>
              ) : null}
            </Card>
          ) : null}
          {features.has("labor") && manager ? (
            <Card title="مهمة يدوية" icon="plus">
              <ActionForm action={createMoveTaskAction} submitLabel="أضف للطابور">
                <div className="grid grid-cols-2 gap-2">
                  <Field label="النوع">
                    <select name="kind" defaultValue="move" className={inputClass}>
                      <option value="move">نقل</option>
                      <option value="putaway">تسكين</option>
                      <option value="count">جرد</option>
                    </select>
                  </Field>
                  <Field label="الأولوية 1–9">
                    <input name="priority" inputMode="numeric" defaultValue="5" className={`${inputClass} ltr-value`} />
                  </Field>
                </div>
                <VariantSelect variants={variants} required={false} />
                <LocationSelect locations={places} name="fromLocationId" label="من" required={false} />
                <LocationSelect locations={places} name="toLocationId" label="إلى" required={false} />
                <Field label="الكمية">
                  <input name="quantity" inputMode="decimal" className={`${inputClass} ltr-value`} />
                </Field>
              </ActionForm>
            </Card>
          ) : null}
          {!features.has("labor") ? <Notice tone="info">طابور العمال والإنتاجية مقفلان لمستودعك؛ مهام التعبئة تظهر أعلاه.</Notice> : null}
        </div>
      </div>
    </div>
  );
}

export default function TasksPage() {
  return (
    <div className="space-y-6">
      <PageHeader icon="tasks" title="المهام والإنتاجية" description="طابور مهام متداخل: كل عامل يأخذ الأهم ثم الأقرب إليه، مع قياس إنتاجية حقيقي وإعادة تعبئة رفوف التجهيز." />
      <Suspense fallback={<Loading variant="split" />}>
        <TasksContent />
      </Suspense>
    </div>
  );
}
