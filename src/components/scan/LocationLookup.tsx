"use client";
// أين الصنف؟ وما في هذا الموقع؟ بالاسم أو الصوت أو القارئ أو الكاميرا: موقع ← محتوياته، وصنف ← أماكن تخزينه.
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { resolveScan, type ScanLocation, type ScanVariant } from "@/core/barcode/scan";
import { TERMS } from "@/core/edition";
import { Picker } from "@/components/ui/Picker";
import { playCue } from "@/lib/sound";
import { CameraScanner } from "./CameraScanner";

export function LocationLookup({ variants, locations }: { variants: readonly ScanVariant[]; locations: readonly (ScanLocation & { name: string })[] }) {
  const router = useRouter();
  const [problem, setProblem] = useState<string | null>(null);
  const options = useMemo(
    () => [
      ...locations.map((l) => ({ value: `at=${l.id}`, label: l.name, hint: `موقع ${l.path}`, codes: [l.code, l.path] })),
      ...variants.map((v) => ({ value: `item=${v.id}`, label: v.label, hint: `صنف ${v.sku}`, codes: [v.sku, v.barcode] })),
    ],
    [locations, variants],
  );
  const show = (value: string) => {
    setProblem(null);
    router.push(`/locations?${value}#lookup`);
  };

  function onCamera(raw: string) {
    const r = resolveScan(raw, { variants, locations });
    playCue(r.type === "unknown" ? "error" : "scan");
    if (r.type === "location") show(`at=${r.location.id}`);
    else if (r.type === "variant") show(`item=${r.variant.id}`);
    else setProblem(`لا صنف ولا موقع بهذا الرمز في هذا ${TERMS.thePlace}: ${r.code}`);
  }

  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium text-ink-800">أين الصنف؟ وما في هذا الموقع؟</p>
      <div className="flex items-start gap-2">
        <Picker options={options} native={0} value="" onChange={(v) => v && show(v)} label="ابحث عن صنف أو موقع" placeholder="اكتب صنفاً أو موقعاً، أو قله، أو امسحه" className="min-w-0 flex-1" />
        <CameraScanner onCode={onCamera} />
      </div>
      {problem ? (
        <p role="alert" className="text-xs text-rose-700">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
