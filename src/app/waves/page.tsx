import { count } from "@/lib/arabic";
import type { Metadata } from "next";
import { Suspense } from "react";
import { listWaveCandidates, listWaves, type Wave } from "@/core/services/outbound";
import { confirmWaveStopAction, createWaveAction } from "@/server/actions/enterprise";
import { getFeatures, requireStore } from "@/server/auth/session";
import { hasRole } from "@/core/services/memberships";
import { ActionButton, ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { Badge, Code, Qty, Stat, StatStrip } from "@/components/ui/kit";
import { Card, EmptyState, Loading, Notice, PageHeader } from "@/components/ui/layout";
import { inputClass } from "@/components/ui/styles";
import { FeatureLocked } from "@/components/wms/common";

export const metadata: Metadata = { title: "الموجات والدفعات" };

const STRATEGY: Record<Wave["strategy"], { label: string; hint: string }> = {
  wave: { label: "موجة", hint: "قوائم مستقلة تُطلق معاً" },
  batch: { label: "دفعة بسلة", hint: "مسار واحد لكل الطلبات وخانة لكل طلب" },
  zone: { label: "مناطق", hint: "كل عامل منطقته فقط" },
};

const TOTE_TONES = ["bg-brand-400 text-night", "bg-sky-500 text-night", "bg-violet-500 text-night", "bg-emerald-500 text-night", "bg-rose-500 text-night", "bg-amber-500 text-night"];

function WaveRoute({ w }: { w: Wave }) {
  const picked = w.stops.filter((s) => s.pickedAt).length;
  const ratio = w.stops.length ? picked / w.stops.length : 0;
  const zones = [...new Set(w.stops.map((s) => s.zone))];
  const groups = w.strategy === "zone" ? zones.map((z) => ({ zone: z, stops: w.stops.filter((s) => s.zone === z) })) : [{ zone: "", stops: w.stops }];
  const totes = new Map(w.orders.map((o, i) => [o, i]));
  return (
    <Card
      title={`${STRATEGY[w.strategy].label} ${w.reference}`}
      icon="waves"
      description={`${count(w.orders.length, "order")} · ${count(w.stops.length, "stop")} · ${STRATEGY[w.strategy].hint}`}
      action={w.status === "picked" ? <Badge tone="emerald" dot>مكتملة</Badge> : <Badge tone="brand" dot>{picked}/{w.stops.length}</Badge>}
    >
      <div className="h-1.5 overflow-hidden rounded-full bg-ink-100">
        <div className="meter-fill h-full rounded-full bg-brand-500 rtl:origin-right ltr:origin-left" style={{ transform: `scaleX(${ratio})` }} />
      </div>
      {w.strategy === "batch" ? (
        <ul className="flex flex-wrap gap-2" aria-label="خانات السلة">
          {w.orders.map((o, i) => (
            <li key={o} className="flex items-center gap-1.5 rounded-full bg-ink-50 py-1 pe-3 ps-1 text-xs ring-1 ring-ink-900/5">
              <span className={`flex size-5 items-center justify-center rounded-full text-[11px] font-bold ${TOTE_TONES[i % TOTE_TONES.length]}`}>{i + 1}</span>
              <Code muted>{o}</Code>
            </li>
          ))}
        </ul>
      ) : null}
      {groups.map((g) => (
        <div key={g.zone || "all"} className="space-y-2">
          {g.zone ? (
            <p className="flex items-center gap-2 text-xs font-semibold text-ink-600">
              <span className="size-1.5 rounded-full bg-brand-400" aria-hidden="true" /> منطقة <Code muted>{g.zone}</Code>
            </p>
          ) : null}
          <ol className="relative space-y-2 border-s-2 border-dashed border-ink-200 ps-4">
            {g.stops.map((s, i) => {
              const tote = s.tote ?? (w.strategy === "batch" ? (totes.get(s.orderRef) ?? 0) + 1 : null);
              return (
                <li
                  key={s.lineId}
                  className={`pop-in relative flex flex-wrap items-center gap-3 rounded-xl px-3 py-2.5 ring-1 transition-colors ${s.pickedAt ? "bg-emerald-50/60 ring-emerald-600/10" : "bg-paper ring-ink-900/10"}`}
                  style={{ animationDelay: `${Math.min(i, 10) * 40}ms` }}
                >
                  <span className={`absolute -start-[1.4rem] top-1/2 size-3 -translate-y-1/2 rounded-full ring-4 ring-paper ${s.pickedAt ? "bg-emerald-500" : "bg-ink-300"}`} aria-hidden="true" />
                  <Code>{s.path}</Code>
                  <span className="min-w-0 flex-1 basis-44 truncate text-sm">
                    <Code muted>{s.sku}</Code> {s.name}
                  </span>
                  {s.lotCode ? <Badge tone="violet">{s.lotCode}</Badge> : null}
                  {tote ? (
                    <span className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold ${TOTE_TONES[(tote - 1) % TOTE_TONES.length]}`} title={`ضع في خانة ${tote} — ${s.orderRef}`}>
                      خانة {tote}
                    </span>
                  ) : (
                    <Badge>{s.orderRef}</Badge>
                  )}
                  <Qty value={s.quantity} className="font-semibold" />
                  {!s.pickedAt && w.status === "open" ? <ActionButton action={confirmWaveStopAction} fields={{ lineId: s.lineId }} label="سحبت" variant="primary" size="xs" /> : null}
                </li>
              );
            })}
          </ol>
        </div>
      ))}
    </Card>
  );
}

async function WavesContent() {
  const ctx = await requireStore();
  if (!(await getFeatures()).has("waves")) return <FeatureLocked feature="waves" />;
  const [waves, candidates] = await Promise.all([listWaves(ctx.db, ctx.tenant.id), listWaveCandidates(ctx.db, ctx.tenant.id)]);
  const open = waves.filter((w) => w.status === "open");
  const canCreate = hasRole(ctx.role, "manager");
  return (
    <div className="space-y-6">
      <StatStrip label="ملخص الموجات">
        <Stat icon="waves" tone="brand" label="موجات مفتوحة" value={open.length} />
        <Stat icon="tag" label="طلبات جاهزة للتجهيز" value={candidates.length} />
        <Stat icon="locations" label="محطات متبقية" value={open.reduce((n, w) => n + w.stops.filter((s) => !s.pickedAt).length, 0)} />
        <Stat icon="shield" tone="emerald" label="موجات مكتملة" value={waves.length - open.length} />
      </StatStrip>
      <div className="grid gap-6 lg:grid-cols-[1fr_24rem] [&>*]:min-w-0">
        <div className="space-y-4">
          {waves.length === 0 ? (
            <Card>
              <EmptyState icon="waves">لا موجات بعد. اختر طلبات محجوزة وأطلق موجة: مسار واحد بدل جولة لكل طلب.</EmptyState>
            </Card>
          ) : (
            waves.map((w) => <WaveRoute key={w.id} w={w} />)
          )}
        </div>
        <Card title="إطلاق موجة" icon="plus" description="الطلبات ذات الحجوزات النشطة دون قائمة تجهيز مفتوحة" className="lg:sticky lg:top-20 lg:self-start">
          {!canCreate ? (
            <Notice tone="info">إطلاق الموجات للمدير. يمكنك تنفيذ محطات السحب المفتوحة.</Notice>
          ) : candidates.length === 0 ? (
            <EmptyState icon="tag">لا طلبات جاهزة. احجز كميات لطلب من صفحة الحجوزات أو عبر API.</EmptyState>
          ) : (
            <ActionForm action={createWaveAction} submitLabel="أطلق الموجة">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="رقم الموجة">
                  <input name="reference" required placeholder="WV-1001" className={`${inputClass} ltr-value`} />
                </Field>
                <Field label="سياسة السحب">
                  <select name="policy" defaultValue="fefo" className={inputClass}>
                    <option value="fefo">FEFO</option>
                    <option value="fifo">FIFO</option>
                  </select>
                </Field>
              </div>
              <fieldset className="space-y-2">
                <legend className="mb-1 text-sm font-medium text-ink-800">الاستراتيجية</legend>
                {(Object.keys(STRATEGY) as Wave["strategy"][]).map((k) => (
                  <label key={k} className="flex cursor-pointer items-start gap-3 rounded-xl px-3 py-2 ring-1 ring-ink-900/10 transition-colors has-[:checked]:bg-brand-400/10 has-[:checked]:ring-brand-400">
                    <input type="radio" name="strategy" value={k} defaultChecked={k === "batch"} className="mt-1 accent-brand-500" />
                    <span>
                      <span className="block text-sm font-medium">{STRATEGY[k].label}</span>
                      <span className="block text-xs text-ink-500">{STRATEGY[k].hint}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
              <fieldset className="space-y-2">
                <legend className="mb-1 text-sm font-medium text-ink-800">الطلبات</legend>
                {candidates.map((c) => (
                  <label key={c.orderRef} className="flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2 ring-1 ring-ink-900/10 has-[:checked]:bg-brand-400/10 has-[:checked]:ring-brand-400">
                    <input type="checkbox" name="orderRef" value={c.orderRef} defaultChecked className="accent-brand-500" />
                    <Code>{c.orderRef}</Code>
                    <span className="min-w-0 flex-1 basis-44 truncate text-xs text-ink-500">{c.customer ?? "—"}</span>
                    <span className="text-xs text-ink-600">
                      {c.lines} صنف · <Qty value={c.units} />
                    </span>
                  </label>
                ))}
              </fieldset>
            </ActionForm>
          )}
        </Card>
      </div>
    </div>
  );
}

export default function WavesPage() {
  return (
    <div className="space-y-6">
      <PageHeader icon="waves" title="الموجات والدفعات والمناطق" description="جهّز عدة طلبات في جولة واحدة: سلة مقسمة بخانة لكل طلب، أو مسار مقسوم حسب المنطقة." />
      <Suspense fallback={<Loading variant="stock" />}>
        <WavesContent />
      </Suspense>
    </div>
  );
}
