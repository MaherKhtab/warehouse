"use client";
// اختيار المتجر المستهدف في لوحة التخصيص: الانتقال لصفحته مع الإبقاء على التبويب الحالي.
import { useRouter, useSearchParams } from "next/navigation";
import { inputClass } from "@/components/ui/styles";

export function TenantPicker({ current, tenants }: { current: string; tenants: readonly { id: string; name: string; slug: string }[] }) {
  const router = useRouter();
  const params = useSearchParams();
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="shrink-0 font-medium text-ink-700">المتجر:</span>
      <select
        className={`${inputClass} min-w-56`}
        value={current}
        onChange={(e) => router.push(`/admin/tenants/${e.target.value}${params.size ? `?${params.toString()}` : ""}`)}
      >
        {tenants.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name} — {t.slug}
          </option>
        ))}
      </select>
    </label>
  );
}
