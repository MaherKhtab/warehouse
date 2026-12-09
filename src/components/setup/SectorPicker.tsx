"use client";
import { PRESETS, SECTOR_IDS, type SectorId } from "@/core/presets";
import type { SectorConfig } from "@/lib/sector-config-store";

interface Props {
  config: SectorConfig;
  onChange: (config: SectorConfig) => void;
}

/** تفعيل قطاع أو أكثر لنفس المتجر، واختيار القطاع الأساسي. */
export function SectorPicker({ config, onChange }: Props) {
  function toggle(id: SectorId) {
    const enabled = config.sectors.includes(id);
    if (enabled && config.sectors.length === 1) return; // قطاع واحد على الأقل
    const sectors = enabled ? config.sectors.filter((s) => s !== id) : [...config.sectors, id];
    const primary = sectors.includes(config.primary) ? config.primary : (sectors[0] ?? id);
    onChange({ sectors, primary });
  }

  return (
    <fieldset className="grid gap-3 sm:grid-cols-3">
      <legend className="mb-3 text-sm font-medium text-ink-700">القطاعات المفعّلة في المتجر</legend>
      {SECTOR_IDS.map((id) => {
        const enabled = config.sectors.includes(id);
        return (
          <div
            key={id}
            className={`rounded-xl border p-4 transition ${enabled ? "border-ink-900 bg-white" : "border-ink-200 bg-ink-100"}`}
          >
            <label className="flex cursor-pointer items-center gap-2 font-semibold">
              <input type="checkbox" checked={enabled} onChange={() => toggle(id)} className="size-4" />
              {PRESETS[id].nameAr}
            </label>
            <p className="mt-2 ps-6 text-xs text-ink-600">{PRESETS[id].descriptionAr}</p>
            <label className="mt-3 flex items-center gap-2 ps-6 text-xs text-ink-700">
              <input
                type="radio"
                name="primary-sector"
                disabled={!enabled}
                checked={config.primary === id}
                onChange={() => onChange({ ...config, primary: id })}
              />
              القطاع الأساسي
            </label>
          </div>
        );
      })}
    </fieldset>
  );
}
