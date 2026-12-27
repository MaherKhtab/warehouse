"use client";
// استيراد الأصناف: اختيار ملف Excel/CSV ← قراءته في المتصفح ← معاينة الأعمدة المتعرَّف عليها والأخطاء بأرقام أسطرها
// ← اختيار موقع الكميات الافتتاحية ← استيراد في معاملة واحدة على الخادم (يُعاد التحقق هناك من الصفر).
import { count } from "@/lib/arabic";
import Link from "next/link";
import { useMemo, useState } from "react";
import type { TenantCustomization } from "@/core/customization";
import { IMPORT_FIELD_LABELS, buildImportRows, customColumns, importTemplateCsv, type ImportField } from "@/core/catalog-import";
import { readSpreadsheet, type Grid } from "@/lib/import/spreadsheet";
import { Icon } from "@/components/shell/icons";
import { FormStatus, SubmitButton } from "@/components/ui/form";
import { btn, inputClass } from "@/components/ui/styles";
import { useFormAction } from "@/components/ui/use-form-action";
import { importCatalogAction } from "@/server/actions/catalog-import";

const fmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

export function ImportWizard({ locations, withColor, customization }: { locations: readonly { id: string; path: string; name: string }[]; withColor: boolean; customization: TenantCustomization }) {
  const extra = useMemo(() => customColumns(customization).map((x) => x.header), [customization]);
  const [grid, setGrid] = useState<Grid | null>(null);
  const [fileName, setFileName] = useState("");
  const [readError, setReadError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const form = useFormAction(importCatalogAction);

  const parsed = useMemo(() => (grid ? buildImportRows(grid, customization) : null), [grid, customization]);
  const templateHref = useMemo(() => `data:text/csv;charset=utf-8,${encodeURIComponent(importTemplateCsv(withColor, extra))}`, [withColor, extra]);
  const products = parsed ? new Set(parsed.rows.map((r) => `${r.name}|${r.category ?? ""}`)).size : 0;
  const totalQty = parsed ? parsed.rows.reduce((n, r) => n + r.qty, 0) : 0;
  const serverIssues = form.state.status === "error" ? (form.state.issues ?? []) : [];
  const done = form.state.status === "ok";

  async function onFile(file: File | undefined) {
    setReadError(null);
    setGrid(null);
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setReadError("الملف أكبر من 8 ميغابايت؛ قسّمه إلى ملفات أصغر");
      return;
    }
    setReading(true);
    try {
      setFileName(file.name);
      setGrid(await readSpreadsheet(file));
    } catch (e) {
      setReadError(e instanceof Error ? e.message : "تعذرت قراءة الملف");
    } finally {
      setReading(false);
    }
  }

  const mappedFields = parsed ? (Object.keys(parsed.mapped) as ImportField[]) : [];

  return (
    <div className="space-y-5">
      <section className="rounded-3xl bg-paper p-5 shadow-card ring-1 ring-ink-900/5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-bold text-ink-900">1. اختر الملف</h2>
            <p className="text-sm text-ink-500">
              Excel ‏(.xlsx) أو CSV. الصف الأول عناوين الأعمدة بالعربية أو الإنجليزية: الاسم، الرمز، الباركود، التصنيف، السعر، الكمية… ولا يلزم ترتيب معيّن.
              {extra.length ? ` وخاناتك الإضافية أعمدة أيضاً: ${extra.join("، ")}.` : ""}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <a href={templateHref} download="قالب-استيراد-الأصناف.csv" className={btn("secondary", "sm")}>
              <Icon name="download" className="size-4" />
              تنزيل قالب جاهز
            </a>
            <a href="/export/products.csv" download className={btn("secondary", "sm")}>
              <Icon name="download" className="size-4" />
              تصدير أصنافك الحالية
            </a>
          </div>
        </div>
        <label className="mt-4 flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-ink-900/15 px-6 py-10 text-center transition-colors hover:border-brand-500/50 hover:bg-brand-500/[0.03]">
          <Icon name="folder" className="size-8 text-brand-600" />
          <span className="font-medium text-ink-800">{reading ? "جارٍ قراءة الملف…" : fileName || "اضغط لاختيار ملف"}</span>
          <span className="text-xs text-ink-500">يُقرأ الملف على جهازك أولاً للمعاينة، ولا يُحفظ شيء قبل الضغط على «استيراد»</span>
          <input
            type="file"
            accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
        </label>
        {readError ? <p role="alert" className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-800 ring-1 ring-rose-200/70">{readError}</p> : null}
      </section>

      {parsed ? (
        <section className="space-y-4 rounded-3xl bg-paper p-5 shadow-card ring-1 ring-ink-900/5 sm:p-6">
          <h2 className="font-bold text-ink-900">2. راجع المعاينة</h2>
          <div className="flex flex-wrap gap-2 text-xs">
            {mappedFields.map((f) => (
              <span key={f} className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-1 text-emerald-700">
                <Icon name="check" className="size-3.5" />
                {IMPORT_FIELD_LABELS[f]}
              </span>
            ))}
            {parsed.custom.map((f) => (
              <span key={f.id} className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2.5 py-1 text-violet-700">
                <Icon name="check" className="size-3.5" />
                {f.label}
              </span>
            ))}
            {mappedFields.length === 0 ? <span className="text-ink-500">لم يُتعرَّف على أي عمود</span> : null}
          </div>
          <dl className="grid grid-cols-3 gap-3 text-center">
            {[
              ["أصناف", parsed.rows.length],
              ["منتجات", products],
              ["الكمية الافتتاحية", totalQty],
            ].map(([label, value]) => (
              <div key={label} className="rounded-2xl bg-canvas px-3 py-3">
                <dt className="text-xs text-ink-500">{label}</dt>
                <dd className="ltr-value text-xl font-bold text-ink-900">{fmt.format(Number(value))}</dd>
              </div>
            ))}
          </dl>

          {parsed.issues.length ? (
            <div role="alert" className="space-y-1.5 rounded-2xl bg-rose-50 p-4 text-sm text-rose-900 ring-1 ring-rose-200/70">
              <p className="font-semibold">في الملف {parsed.issues.length} خطأ — صحّحها في Excel ثم اختر الملف من جديد:</p>
              <ul className="max-h-48 space-y-1 overflow-y-auto">
                {parsed.issues.slice(0, 100).map((i, k) => (
                  <li key={k}>
                    {i.line ? <span className="font-medium">السطر {i.line}: </span> : null}
                    {i.message}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="overflow-x-auto rounded-2xl ring-1 ring-ink-900/5">
            <table className="w-full min-w-[40rem] text-sm">
              <thead className="bg-canvas text-xs text-ink-500">
                <tr>
                  <th className="px-3 py-2 text-start font-medium">السطر</th>
                  <th className="px-3 py-2 text-start font-medium">الاسم</th>
                  <th className="px-3 py-2 text-start font-medium">الرمز</th>
                  <th className="px-3 py-2 text-start font-medium">التصنيف</th>
                  <th className="px-3 py-2 text-end font-medium">السعر</th>
                  <th className="px-3 py-2 text-end font-medium">الكمية</th>
                </tr>
              </thead>
              <tbody>
                {parsed.rows.slice(0, 50).map((r) => (
                  <tr key={r.line} className="border-t border-ink-900/5">
                    <td className="ltr-value px-3 py-2 text-ink-400">{r.line}</td>
                    <td className="px-3 py-2 text-ink-900">
                      {r.name}
                      {r.variant ? <span className="text-ink-500"> · {r.variant}</span> : null}
                    </td>
                    <td className="ltr-value px-3 py-2 font-mono text-xs text-ink-600">{r.sku}</td>
                    <td className="px-3 py-2 text-ink-600">{r.category ?? "—"}</td>
                    <td className="ltr-value px-3 py-2 text-end">{r.price === null ? "—" : fmt.format(r.price)}</td>
                    <td className="ltr-value px-3 py-2 text-end font-semibold">{fmt.format(r.qty)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {parsed.rows.length > 50 ? <p className="bg-canvas px-3 py-2 text-center text-xs text-ink-500">والبقية: {count(parsed.rows.length - 50, "line")}</p> : null}
          </div>
        </section>
      ) : null}

      {parsed && parsed.rows.length > 0 && parsed.issues.length === 0 && !done ? (
        <form onSubmit={form.onSubmit} className="space-y-4 rounded-3xl bg-paper p-5 shadow-card ring-1 ring-ink-900/5 sm:p-6">
          <h2 className="font-bold text-ink-900">3. استورد</h2>
          <input type="hidden" name="grid" value={JSON.stringify(grid)} />
          {totalQty > 0 ? (
            <label className="block space-y-1.5 text-sm">
              <span className="font-medium text-ink-800">ضع الكميات الافتتاحية في</span>
              <select name="locationId" required className={inputClass} defaultValue={locations[0]?.id ?? ""}>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} — {l.path}
                  </option>
                ))}
              </select>
              <span className="block text-xs text-ink-500">تُسجَّل كل كمية حركة استلام «استيراد افتتاحي» في الدفتر — لا رصيد بلا حركة.</span>
            </label>
          ) : null}
          {totalQty > 0 && locations.length === 0 ? (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">
              أنشئ موقعاً واحداً على الأقل أولاً من <Link href="/locations" className="font-semibold underline">المواقع</Link>.
            </p>
          ) : null}
          {parsed.custom.length ? (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="updateExisting" className="mt-1 accent-brand-500" />
              <span>
                <span className="font-medium text-ink-800">الصنف الموجود بالرمز نفسه: عبّئ خاناته الإضافية فقط</span>
                <span className="block text-xs text-ink-500">لا يتغيّر اسمه ولا سعره ولا كميته، والخلية الفارغة لا تمسح قيمة محفوظة.</span>
              </span>
            </label>
          ) : null}
          <FormStatus state={form.state} pending={form.pending} />
          {serverIssues.length ? (
            <ul className="max-h-48 space-y-1 overflow-y-auto rounded-2xl bg-rose-50 p-4 text-sm text-rose-900 ring-1 ring-rose-200/70">
              {serverIssues.map((i, k) => (
                <li key={k}>
                  <span className="font-medium">{i.key}: </span>
                  {i.message}
                </li>
              ))}
            </ul>
          ) : null}
          <SubmitButton pending={form.pending} pendingLabel="جارٍ الاستيراد… قد يستغرق دقيقة للملفات الكبيرة">
            استيراد {count(parsed.rows.length, "item")}
          </SubmitButton>
        </form>
      ) : null}

      {done ? (
        <div className="space-y-3 rounded-3xl bg-paper p-5 shadow-card ring-1 ring-ink-900/5 sm:p-6">
          <FormStatus state={form.state} pending={form.pending} />
          <div className="flex flex-wrap gap-2">
            <Link href="/catalog" className={btn("primary", "sm")}>
              عرض الأصناف
            </Link>
            <button type="button" onClick={() => window.location.reload()} className={btn("secondary", "sm")}>
              استيراد ملف آخر
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
