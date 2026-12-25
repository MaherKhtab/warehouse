import type { Metadata } from "next";
import { SimpleGuide } from "@/components/ui/SimpleGuide";
import { Suspense } from "react";
import {
  SYMBOLOGY_LABELS,
  locationLabel,
  variantLabel,
  type LabelContent,
  type LabelOptions,
  type SymbologyChoice,
} from "@/core/barcode/labels";
import { LIMITS } from "@/core/plans";
import { PRESETS, type Attributes, type SectorId } from "@/core/presets";
import { listLabelVariants } from "@/core/services/catalog";
import { listLocations } from "@/core/services/locations";
import { PrintButton } from "@/components/labels/PrintButton";
import { Card, Loading, PageHeader } from "@/components/ui/layout";
import { inputClass } from "@/components/ui/styles";
import { requireStore } from "@/server/auth/session";
import { renderBarcodeSvg } from "@/server/barcode-svg";
import { btn } from "@/components/ui/styles";

export const metadata: Metadata = { title: "الملصقات والباركود" };

type Params = Record<string, string | string[] | undefined>;

const LAYOUTS = {
  thermal: { label: "طابعة حرارية 50×30 مم (ملصق لكل صفحة)", page: "@page { size: 50mm 30mm; margin: 0 }" },
  a4: { label: "ورق A4 (3 أعمدة)", page: "@page { size: A4; margin: 8mm }" },
} as const;
type Layout = keyof typeof LAYOUTS;

const SYMBOLOGIES = Object.keys(SYMBOLOGY_LABELS) as SymbologyChoice[];

function list(v: string | string[] | undefined): string[] {
  return (Array.isArray(v) ? v : v ? [v] : []).filter((x) => /^[0-9a-f-]{36}$/i.test(x));
}

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

/** خصائص النسخة كنص مقروء بأسماء الحقول العربية (المقاس/اللون...). */
function attributesText(sector: SectorId, attributes: Attributes): string | null {
  const preset = PRESETS[sector];
  const parts = Object.entries(attributes).flatMap(([key, value]) => {
    const field = preset.fields.find((f) => f.level === "variant" && f.key === key);
    if (!field || typeof value === "object" || field.type === "boolean") return [];
    const text = field.options?.find((o) => o.value === value)?.label ?? String(value);
    return [`${field.label}: ${text}`];
  });
  return parts.length ? parts.join(" · ") : null;
}

function LabelCard({ label, svg }: { label: LabelContent; svg: string | null }) {
  return (
    <div className="label" dir="rtl">
      <p className="label-title" dir="auto">
        {label.title}
      </p>
      {label.subtitle ? (
        <p className="label-sub" dir="auto">
          {label.subtitle}
        </p>
      ) : null}
      {svg ? (
        // SVG مولّد على الخادم من مسارات فقط (بلا نص/سكربت) — انظر server/barcode-svg.ts
        <div className="label-code" dangerouslySetInnerHTML={{ __html: svg }} />
      ) : (
        <p className="label-error">{label.code.ok ? "تعذر رسم الرمز" : label.code.error}</p>
      )}
      <div className="label-foot">
        {label.code.ok ? <span className="ltr-value">{label.code.humanText}</span> : <span />}
        {label.price ? <b className="ltr-value">{label.price}</b> : null}
      </div>
    </div>
  );
}

async function LabelsContent({ searchParams }: { searchParams: Promise<Params> }) {
  const ctx = await requireStore();
  const sp = await searchParams;
  const [variants, locations] = await Promise.all([listLabelVariants(ctx.db, ctx.tenant.id), listLocations(ctx.db, ctx.tenant.id)]);
  const physical = locations.filter((l) => !l.isVirtual);

  const selectedV = new Set(list(sp.v));
  const selectedL = new Set(list(sp.l));
  const layout: Layout = one(sp.layout) === "a4" ? "a4" : "thermal";
  const symRaw = one(sp.sym);
  const symbology: SymbologyChoice = SYMBOLOGIES.includes(symRaw as SymbologyChoice) ? (symRaw as SymbologyChoice) : "auto";
  // "_" علامة إرسال النموذج: تفرّق بين "لم يُرسل بعد" (افتراضي) و"أُرسل مع إلغاء كل الحقول"
  const fields = new Set(sp.f === undefined ? ["name", "price", "attrs"] : Array.isArray(sp.f) ? sp.f : [sp.f]);
  const copies = Math.min(Math.max(Number(one(sp.copies)) || 1, 1), 50);
  const lotCode = one(sp.lot)?.trim() || undefined;
  const expiresOn = one(sp.exp)?.trim() || undefined;

  const options: LabelOptions = {
    symbology,
    showName: fields.has("name"),
    showPrice: fields.has("price"),
    showAttributes: fields.has("attrs"),
    lotCode,
    expiresOn,
  };

  const contents: LabelContent[] = [
    ...variants
      .filter((v) => selectedV.has(v.id))
      .map((v) =>
        variantLabel(
          { id: v.id, sku: v.sku, barcode: v.barcode, name: v.name, price: v.price, attributesText: attributesText(v.sector, v.attributes) },
          options,
        ),
      ),
    ...physical
      .filter((l) => selectedL.has(l.id))
      .map((l) => locationLabel({ id: l.id, code: l.code, path: l.path, name: l.name }, options)),
  ];
  const svgs = new Map(contents.map((c) => [c.key, renderBarcodeSvg(c.code)]));
  // حد تشغيلي لدفعة الطباعة الواحدة (حماية المتصفح)، لا قيد اشتراك
  const maxLabels = LIMITS[ctx.tenant.plan].labelsPerPrint;
  const requested = contents.length * copies;
  const sheet = contents.flatMap((c) => Array.from({ length: copies }, (_, i) => ({ c, i }))).slice(0, maxLabels);
  const capped = requested > sheet.length;

  return (
    <div className={`space-y-6 label-${layout}`}>
      <style>{LAYOUTS[layout].page}</style>

      <form method="get" className="no-print grid gap-6 lg:grid-cols-[1fr_20rem] [&>*]:min-w-0">
        <Card title="ماذا تطبع؟" icon="tag" description="اختر الأصناف والمواقع، ثم اضغط «معاينة»">
          <div className="grid gap-6 md:grid-cols-2">
            <fieldset className="space-y-1">
              <legend className="mb-2 text-sm font-medium text-ink-700">الأصناف ({variants.length})</legend>
              <div className="max-h-72 space-y-1 overflow-y-auto pe-2 text-sm">
                {variants.map((v) => (
                  <label key={v.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-ink-50 has-[:checked]:bg-brand-400/10">
                    <input type="checkbox" name="v" value={v.id} defaultChecked={selectedV.has(v.id)} />
                    <span className="ltr-value font-mono">{v.sku}</span>
                    <span className="truncate text-ink-500">{v.name}</span>
                    {v.barcode ? <span className="text-xs text-emerald-700">باركود</span> : null}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset className="space-y-1">
              <legend className="mb-2 text-sm font-medium text-ink-700">المواقع ({physical.length})</legend>
              <div className="max-h-72 space-y-1 overflow-y-auto pe-2 text-sm">
                {physical.map((l) => (
                  <label key={l.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-ink-50 has-[:checked]:bg-brand-400/10">
                    <input type="checkbox" name="l" value={l.id} defaultChecked={selectedL.has(l.id)} />
                    <span className="ltr-value font-mono">{l.path}</span>
                    <span className="truncate text-ink-500">{l.name}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
        </Card>

        <Card title="الإعدادات" icon="labels" className="lg:sticky lg:top-20 lg:self-start">
          <div className="space-y-3 text-sm">
            <label className="block space-y-1">
              <span className="font-medium text-ink-700">نوع الرمز</span>
              <select name="sym" defaultValue={symbology} className={inputClass}>
                {SYMBOLOGIES.map((s) => (
                  <option key={s} value={s}>
                    {SYMBOLOGY_LABELS[s]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="font-medium text-ink-700">التخطيط</span>
              <select name="layout" defaultValue={layout} className={inputClass}>
                {(Object.keys(LAYOUTS) as Layout[]).map((k) => (
                  <option key={k} value={k}>
                    {LAYOUTS[k].label}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="space-y-1">
              <legend className="font-medium text-ink-700">الحقول</legend>
              <input type="hidden" name="f" value="_" />
              {(
                [
                  ["name", "اسم الصنف"],
                  ["price", "السعر"],
                  ["attrs", "المقاس/اللون والخصائص"],
                ] as const
              ).map(([k, label]) => (
                <label key={k} className="flex items-center gap-2">
                  <input type="checkbox" name="f" value={k} defaultChecked={fields.has(k)} /> {label}
                </label>
              ))}
            </fieldset>
            <label className="block space-y-1">
              <span className="font-medium text-ink-700">النسخ لكل ملصق</span>
              <input name="copies" type="number" min={1} max={50} defaultValue={copies} className={`${inputClass} ltr-value`} />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="font-medium text-ink-700">التشغيلة (GS1)</span>
                <input name="lot" defaultValue={lotCode} className={`${inputClass} ltr-value`} />
              </label>
              <label className="block space-y-1">
                <span className="font-medium text-ink-700">الصلاحية (GS1)</span>
                <input name="exp" type="date" defaultValue={expiresOn} className={`${inputClass} ltr-value`} />
              </label>
            </div>
            <button className={`${btn("primary")} w-full`}>معاينة</button>
          </div>
        </Card>
      </form>

      <section className="space-y-3">
        <div className="no-print flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[0.95rem] font-semibold text-ink-900">المعاينة</h2>
          <PrintButton count={sheet.length} />
        </div>
        {capped ? (
          <div className="no-print space-y-3">
            <p className="rounded-xl bg-brand-400/10 px-4 py-2.5 text-sm text-ink-800">
              طلبت {requested} ملصقاً؛ تُعرض أول {sheet.length} فقط
              . قسّمها على أكثر من دفعة.
            </p>
          </div>
        ) : null}
        {sheet.length === 0 ? (
          <p className="no-print rounded-2xl border border-dashed border-ink-300/70 bg-paper p-8 text-center text-sm text-ink-500">اختر أصنافاً أو مواقع ثم اضغط «معاينة».</p>
        ) : (
          <div className="label-sheet">
            {sheet.map(({ c, i }) => (
              <LabelCard key={`${c.key}-${i}`} label={c} svg={svgs.get(c.key) ?? null} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export default function LabelsPage({ searchParams }: { searchParams: Promise<Params> }) {
  return (
    <div className="space-y-6">
      <div className="no-print space-y-6">
        <PageHeader
          icon="labels"
          title="الملصقات والباركود"
          description="EAN-13 للباركود التجاري، Code 128 للرموز الداخلية، QR للأصناف والمواقع، وGS1-128 مع التشغيلة والصلاحية."
        />
        <Suspense fallback={null}>
          <SimpleGuide page="labels" />
        </Suspense>
      </div>
      <Suspense fallback={<Loading />}>
        <LabelsContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
