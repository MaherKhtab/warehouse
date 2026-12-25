import {
  FEATURE_LABELS,
  getActiveFields,
  getHiddenFields,
  type FeatureKey,
  type SectorPreset,
} from "@/core/presets";

/** ملخص ما يغيّره القطاع: الميزات، المصطلحات، الوحدات، والحقول الظاهرة/المخفية. */
export function PresetSummary({ preset }: { preset: SectorPreset }) {
  const features = Object.entries(preset.features) as [FeatureKey, boolean][];
  const t = preset.terminology;
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <section className="rounded-xl border border-ink-200 bg-paper p-4">
        <h3 className="mb-3 font-semibold">الميزات</h3>
        <ul className="space-y-1.5 text-sm">
          {features.map(([key, on]) => (
            <li key={key} className="flex items-center gap-2">
              <span className={`inline-block size-2 rounded-full ${on ? "bg-emerald-500" : "bg-ink-300"}`} />
              <span className={on ? "" : "text-ink-400 line-through"}>{FEATURE_LABELS[key]}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-xl border border-ink-200 bg-paper p-4">
        <h3 className="mb-3 font-semibold">المصطلحات</h3>
        <dl className="grid grid-cols-2 gap-y-1.5 text-sm">
          <dt className="text-ink-500">قالب المنتج</dt>
          <dd>{t.template}</dd>
          <dt className="text-ink-500">النسخة</dt>
          <dd>{t.variant}</dd>
          <dt className="text-ink-500">الرمز</dt>
          <dd>{t.sku}</dd>
          <dt className="text-ink-500">وحدة العدّ</dt>
          <dd>{t.stockItem}</dd>
        </dl>
        <h4 className="mb-2 mt-4 text-sm font-semibold">الوحدات</h4>
        <div className="flex flex-wrap gap-1.5">
          {preset.units.map((u) => (
            <span key={u.id} className="rounded-full bg-ink-100 px-2.5 py-0.5 text-xs">
              {u.label}
              {u.fractional && preset.features.fractionalUnits ? " (عشري)" : ""}
            </span>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-ink-200 bg-paper p-4">
        <h3 className="mb-3 font-semibold">الحقول التخصصية (JSONB)</h3>
        <ul className="space-y-1 text-sm">
          {getActiveFields(preset).map((f) => (
            <li key={`${f.level}:${f.key}`} className="flex justify-between gap-2">
              <span>
                {f.label}
                {f.required ? <span className="text-rose-600"> *</span> : null}
              </span>
              <span className="text-xs text-ink-400">{f.level === "template" ? t.template : t.variant}</span>
            </li>
          ))}
        </ul>
        {getHiddenFields(preset).length > 0 && (
          <p className="mt-3 border-t border-ink-100 pt-2 text-xs text-ink-400">
            مخفية: {getHiddenFields(preset).map((f) => f.label).join("، ")}
          </p>
        )}
      </section>
    </div>
  );
}
