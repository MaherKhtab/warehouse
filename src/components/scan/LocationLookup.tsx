"use client";
// بحث بالمسح في صفحة المواقع: رمز موقع → محتوياته، باركود صنف → أماكن تخزينه. يعمل بالقارئ أو الكاميرا.
import { TERMS } from "@/core/edition";
import { useRouter } from "next/navigation";
import { useState, type KeyboardEvent } from "react";
import { resolveScan, type ScanLocation, type ScanVariant } from "@/core/barcode/scan";
import { inputClass } from "@/components/ui/styles";
import { playCue } from "@/lib/sound";
import { CameraScanner } from "./CameraScanner";

export function LocationLookup({ variants, locations }: { variants: readonly ScanVariant[]; locations: readonly ScanLocation[] }) {
  const router = useRouter();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  function lookup(raw: string) {
    const result = resolveScan(raw, { variants, locations });
    if (result.type === "location") {
      playCue("scan");
      setMessage({ ok: true, text: `الموقع ${result.location.path}` });
      router.push(`/locations?at=${result.location.id}#lookup`);
    } else if (result.type === "variant") {
      playCue("scan");
      setMessage({ ok: true, text: `الصنف ${result.variant.sku}` });
      router.push(`/locations?item=${result.variant.id}#lookup`);
    } else {
      playCue("error");
      setMessage({ ok: false, text: `رمز غير معروف في هذا ${TERMS.thePlace}: ${result.code}` });
    }
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const value = e.currentTarget.value;
    e.currentTarget.value = "";
    lookup(value);
  }

  return (
    <div className="space-y-1.5">
      <label htmlFor="location-lookup" className="block text-sm font-medium text-ink-800">
        امسح موقعاً لعرض محتوياته، أو صنفاً لمعرفة أماكنه
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id="location-lookup"
          onKeyDown={onKey}
          autoComplete="off"
          placeholder="رمز الموقع أو باركود الصنف ثم Enter"
          aria-describedby="location-lookup-msg"
          className={`${inputClass} min-w-0 flex-1 border-dashed`}
        />
        <CameraScanner onCode={lookup} />
      </div>
      <p id="location-lookup-msg" role="status" className={`min-h-4 text-xs ${message?.ok === false ? "text-rose-700" : "text-emerald-700"}`}>
        {message?.text ?? ""}
      </p>
    </div>
  );
}
