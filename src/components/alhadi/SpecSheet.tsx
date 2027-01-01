// مواصفات القطعة سطوراً: رقمها، ودراجتها وسنواتها، وخانات قسمها. ما لم يُكتب لا يظهر.
import { formatCustomValue, resolveForm, type CustomValue, type TenantCustomization } from "@/core/customization";
import { isPartSection, SECTION_KEY } from "@/core/parts-sections";
import type { SectorPreset } from "@/core/presets";
import { PartIcon } from "./PartIcon";

export function SpecSheet({ preset, customization, attributes, values }: { preset: SectorPreset; customization: TenantCustomization; attributes: Readonly<Record<string, unknown>>; values: Readonly<Record<string, CustomValue>> | undefined }) {
  const section = values?.[SECTION_KEY];
  const [from, to] = [values?.year_from, values?.year_to];
  const rows = resolveForm("template", [preset], customization).flatMap((f): [string, string][] => {
    if (f.hidden || f.source === "core" || f.key === SECTION_KEY || f.key === "year_to") return f.key === "year_to" && from === undefined && to !== undefined ? [["حتى سنة", String(to)]] : [];
    if (f.key === "year_from") return from === undefined ? [] : [["سنوات الصنع", to === undefined ? `من ${from}` : `${from}–${to}`]];
    const v = f.source === "custom" ? values?.[f.key] : attributes[f.key];
    if (v === undefined || v === null || v === "" || typeof v === "object") return [];
    const shown = f.custom ? formatCustomValue(f.custom, v as CustomValue) : (f.def?.options?.find((o) => o.value === v)?.label ?? String(v));
    return [[f.label, f.def?.unit ? `${shown} ${f.def.unit}` : shown]];
  });
  return (
    <div className="space-y-4">
      {isPartSection(section) ? <p className="flex items-center gap-2 text-brand-600"><PartIcon section={section} className="size-6" />{section}</p> : <p className="text-sm"><a href="#specs" className="font-medium text-amber-700 underline">بلا قسم بعد. اختر قسمها</a></p>}
      {rows.length ? (
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
          {rows.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-sm text-ink-600">{k}</dt><dd className="font-medium text-ink-900 [overflow-wrap:anywhere]"><bdi>{v}</bdi></dd></div>)}
        </dl>
      ) : null}
    </div>
  );
}
