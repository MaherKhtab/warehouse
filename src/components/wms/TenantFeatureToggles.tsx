"use client";
// مفاتيح ميزات متجر واحد في لوحة مالك المنصة: مكوّن واحد لكل متجر (لا مئات النماذج)،
// أزرار type="button" (لا إرسال أصلي قبل اكتمال التحميل)، وتحديث متفائل يُصحَّح من الخادم.
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { FeatureId } from "@/core/features";
import { IDLE, type ActionState } from "@/lib/action-state";
import { playCue } from "@/lib/sound";
import { setTenantFeatureAction } from "@/server/actions/wms";
import { btn } from "@/components/ui/styles";

export interface ToggleFeature {
  id: FeatureId;
  label: string;
  group: string;
  dbEnforced: boolean;
}

export function TenantFeatureToggles({
  tenantId,
  features,
  disabled,
  action = setTenantFeatureAction,
}: {
  tenantId: string;
  features: readonly ToggleFeature[];
  disabled: readonly FeatureId[];
  /** إجراء الحفظ (افتراضياً حي؛ صفحة تخصيص المتجر تمرر إجراءً يحترم المسودة). */
  action?: (prev: ActionState, fd: FormData) => Promise<ActionState>;
}) {
  const router = useRouter();
  const [locked, setLocked] = useState<ReadonlySet<FeatureId>>(new Set(disabled));
  const [busy, setBusy] = useState<FeatureId | null>(null);
  const [error, setError] = useState<string | null>(null);
  // تحذير أثر ينتظر التأكيد (قفل ميزة مفروضة في قاعدة البيانات مثلاً)
  const [pendingConfirm, setPendingConfirm] = useState<{ id: FeatureId; token: string; message: string; warnings: readonly string[] } | null>(null);
  const [, startTransition] = useTransition();
  const groups = [...new Set(features.map((f) => f.group))];

  function toggle(id: FeatureId, confirmToken?: string) {
    const enable = locked.has(id);
    setBusy(id);
    setError(null);
    setPendingConfirm(null);
    startTransition(async () => {
      const fd = new FormData();
      fd.set("tenantId", tenantId);
      fd.set("feature", id);
      fd.set("enabled", enable ? "true" : "false");
      if (confirmToken) fd.set("confirmToken", confirmToken);
      const result = await action(IDLE, fd);
      setBusy(null);
      if (result.status === "confirm") {
        playCue("error");
        setPendingConfirm({ id, token: result.token, message: result.message, warnings: result.warnings });
      } else if (result.status === "ok") {
        playCue("success");
        setLocked((prev) => {
          const next = new Set(prev);
          if (enable) next.delete(id);
          else next.add(id);
          return next;
        });
        router.refresh();
      } else if (result.status === "error") {
        playCue("error");
        setError(result.message);
      }
    });
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-ink-500" aria-live="polite">
        {locked.size === 0 ? "كل الميزات مفعّلة" : `${locked.size} ميزة مقفلة`}
        {error ? <span role="alert" className="shake ms-2 inline-block text-rose-700">{error}</span> : null}
      </p>
      {pendingConfirm ? (
        <div role="alert" className="space-y-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-300/70">
          <p className="font-semibold">{pendingConfirm.message}</p>
          <ul className="list-disc space-y-0.5 ps-5 text-xs">
            {pendingConfirm.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
          <span className="flex gap-2">
            <button type="button" onClick={() => toggle(pendingConfirm.id, pendingConfirm.token)} disabled={busy !== null} className={btn("danger", "xs")}>
              تأكيد رغم التحذير
            </button>
            <button type="button" onClick={() => setPendingConfirm(null)} className={btn("secondary", "xs")}>
              إلغاء
            </button>
          </span>
        </div>
      ) : null}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {groups.map((g) => (
          <fieldset key={g} className="space-y-2 rounded-xl bg-canvas/70 p-3 ring-1 ring-ink-900/5">
            <legend className="px-1 text-xs font-semibold text-ink-600">{g}</legend>
            {features
              .filter((f) => f.group === g)
              .map((f) => {
                const enabled = !locked.has(f.id);
                return (
                  <div key={f.id} className="flex items-center justify-between gap-2 text-sm">
                    <span className="min-w-0">
                      <span className={`block truncate ${enabled ? "text-ink-900" : "text-ink-400 line-through"}`}>{f.label}</span>
                      {f.dbEnforced ? <span className="text-[10px] text-ink-400">مفروضة في قاعدة البيانات</span> : null}
                    </span>
                    <button
                      type="button"
                      onClick={() => toggle(f.id)}
                      disabled={busy !== null}
                      aria-pressed={enabled}
                      aria-label={`${f.label}: ${enabled ? "مفعّلة — اضغط للقفل" : "مقفلة — اضغط للفتح"}`}
                      className={btn(enabled ? "secondary" : "danger", "xs")}
                    >
                      {busy === f.id ? "…" : enabled ? "مفعّلة" : "مقفلة"}
                    </button>
                  </div>
                );
              })}
          </fieldset>
        ))}
      </div>
    </div>
  );
}
