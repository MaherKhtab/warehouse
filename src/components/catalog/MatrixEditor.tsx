"use client";
// محرر مصفوفة النسخ (مقاس × لون...) مع معاينة الرموز. يُستخدم للمعاينة في التهيئة وداخل نموذج الإنشاء.
import { count } from "@/lib/arabic";
import { useState } from "react";
import { buildVariantMatrix, type SectorPreset } from "@/core/presets";
import { inputClass } from "@/components/ui/form";

interface Props {
  preset: SectorPreset;
  defaultBaseSku?: string;
  /** عند التمرير: تُضاف حقول baseSku وaxes (JSON) إلى النموذج المحيط. */
  formNames?: { baseSku: string; axes: string };
}

const splitValues = (raw: string) => raw.split(/[,،]/).map((v) => v.trim()).filter(Boolean);

export function MatrixEditor({ preset, defaultBaseSku = "MDL01", formNames }: Props) {
  const [baseSku, setBaseSku] = useState(defaultBaseSku);
  const [axes, setAxes] = useState<Record<string, string>>({});

  const axisValues = Object.fromEntries(preset.variantAxes.map((a) => [a, splitValues(axes[a] ?? "")]));
  let rows: ReturnType<typeof buildVariantMatrix> = [];
  let error: string | null = null;
  try {
    rows = buildVariantMatrix(preset, baseSku, axisValues);
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  const labelOf = (axis: string) => preset.fields.find((f) => f.level === "variant" && f.key === axis)?.label ?? axis;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="space-y-1 text-sm">
          <span className="block font-medium text-ink-700">الرمز الأساسي</span>
          <input
            name={formNames?.baseSku}
            className={`${inputClass} ltr-value`}
            value={baseSku}
            onChange={(e) => setBaseSku(e.target.value)}
          />
        </label>
        {preset.variantAxes.map((axis) => {
          const field = preset.fields.find((f) => f.level === "variant" && f.key === axis);
          return (
            <label key={axis} className="space-y-1 text-sm">
              <span className="block font-medium text-ink-700">{labelOf(axis)} (مفصولة بفواصل)</span>
              <input
                className={inputClass}
                placeholder={field?.options ? field.options.map((o) => o.value).slice(0, 3).join("، ") : "أحمر، أسود"}
                value={axes[axis] ?? ""}
                onChange={(e) => setAxes((prev) => ({ ...prev, [axis]: e.target.value }))}
              />
            </label>
          );
        })}
      </div>
      {formNames ? <input type="hidden" name={formNames.axes} value={JSON.stringify(axisValues)} /> : null}

      {error ? (
        <p className="text-sm text-ink-500">{error}</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-ink-200 text-ink-500">
              <th className="py-1.5 text-start font-medium">{preset.terminology.sku}</th>
              {preset.variantAxes.map((a) => (
                <th key={a} className="py-1.5 text-start font-medium">
                  {labelOf(a)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.sku} className="border-b border-ink-100">
                <td className="py-1.5 text-start font-mono"><span className="ltr-value">{r.sku}</span></td>
                {preset.variantAxes.map((a) => (
                  <td key={a} className="py-1.5">
                    {String(r.attributes[a] ?? "")}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="text-xs text-ink-500">{count(rows.length, "variant")} — تُنشأ كلها في معاملة واحدة (كلها أو لا شيء).</p>
    </div>
  );
}
