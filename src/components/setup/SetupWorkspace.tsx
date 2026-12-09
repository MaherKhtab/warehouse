"use client";
// مساحة تجربة التخصيص: تبديل القطاع يغيّر الواجهة فوراً على نفس النواة.
// - مع متجر نشط: الاختيار يُحفظ في جدول tenants (saveSectorsAction).
// - بدون متجر: معاينة محلية محفوظة في localStorage فقط.
import { useState, useTransition } from "react";
import { PRESETS, type SectorId } from "@/core/presets";
import type { ActionState } from "@/lib/action-state";
import { IDLE } from "@/lib/action-state";
import { saveSectorConfig, useSectorConfig, type SectorConfig } from "@/lib/sector-config-store";
import { saveSectorsAction } from "@/server/actions/stores";
import { FormStatus } from "@/components/ui/form";
import { AttributeForm } from "./AttributeForm";
import { MatrixPreview } from "./MatrixPreview";
import { PresetSummary } from "./PresetSummary";
import { SectorPicker } from "./SectorPicker";

export function LocalSetupWorkspace() {
  const config = useSectorConfig();
  return <SetupView config={config} onChange={saveSectorConfig} />;
}

export function StoreSetupWorkspace({ storeName, initial }: { storeName: string; initial: SectorConfig }) {
  const [config, setConfig] = useState(initial);
  const [status, setStatus] = useState<ActionState>(IDLE);
  const [pending, startTransition] = useTransition();

  function change(next: SectorConfig) {
    const previous = config;
    setConfig(next); // تحديث متفائل
    startTransition(async () => {
      const result = await saveSectorsAction(next.sectors, next.primary);
      if (result.status === "error") setConfig(previous);
      setStatus(result);
    });
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-600">
        الإعداد يُحفظ لمتجر <strong>{storeName}</strong>
        {pending ? " — جارٍ الحفظ..." : ""}
      </p>
      <FormStatus state={status} />
      <SetupView config={config} onChange={change} />
    </div>
  );
}

function SetupView({ config, onChange }: { config: SectorConfig; onChange: (c: SectorConfig) => void }) {
  const [chosen, setChosen] = useState<SectorId | null>(null);
  const previewId = chosen && config.sectors.includes(chosen) ? chosen : config.primary;
  const preset = PRESETS[previewId];

  return (
    <div className="space-y-8">
      <SectorPicker config={config} onChange={onChange} />

      {config.sectors.length > 1 && (
        <div role="tablist" className="flex gap-2 border-b border-ink-200">
          {config.sectors.map((id) => (
            <button
              key={id}
              role="tab"
              aria-selected={id === previewId}
              onClick={() => setChosen(id)}
              className={`-mb-px border-b-2 px-4 py-2 text-sm ${
                id === previewId ? "border-ink-900 font-semibold" : "border-transparent text-ink-500"
              }`}
            >
              {PRESETS[id].nameAr}
            </button>
          ))}
        </div>
      )}

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">إعداد قطاع {preset.nameAr}</h2>
        <PresetSummary preset={preset} />
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">نموذج إضافة {preset.terminology.template}</h2>
        {/* key: إعادة ضبط النموذج عند تبديل القطاع */}
        <AttributeForm key={previewId} preset={preset} />
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">مصفوفة {preset.terminology.variantPlural}</h2>
        <MatrixPreview key={previewId} preset={preset} />
      </section>
    </div>
  );
}
