"use client";
// لوحة طقم واحد: مكوناته (تعديل للمدير) وتنفيذ التجميع/التفكيك كعملية ذرية.
import { useEffect, useRef, useState } from "react";
import type { KitCandidate, KitComponent } from "@/core/services/kits";
import { removeKitComponentAction, runKitOperationAction, setKitComponentAction } from "@/server/actions/kits";
import { Field, FormStatus, SubmitButton, inputClass } from "@/components/ui/form";
import { useFormAction } from "@/components/ui/use-form-action";
import { btn } from "@/components/ui/styles";
import { Segmented } from "@/components/ui/Segmented";

export interface KitLocation {
  id: string;
  path: string;
  name: string;
}

interface Props {
  templateId: string;
  kitVariantId: string;
  kitSku: string;
  components: readonly KitComponent[];
  candidates: readonly KitCandidate[];
  locations: readonly KitLocation[];
  canManage: boolean;
}

function newKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function LocationSelect({ name, label, locations }: { name: string; label: string; locations: readonly KitLocation[] }) {
  return (
    <Field label={label}>
      <select name={name} required defaultValue="" className={inputClass}>
        <option value="" disabled>
          — اختر —
        </option>
        {locations.map((l) => (
          <option key={l.id} value={l.id}>
            {l.path} — {l.name}
          </option>
        ))}
      </select>
    </Field>
  );
}

function RemoveComponent({ templateId, kitVariantId, componentVariantId }: { templateId: string; kitVariantId: string; componentVariantId: string }) {
  const { state, pending, onSubmit } = useFormAction(removeKitComponentAction);
  return (
    <form onSubmit={onSubmit} className="inline">
      <input type="hidden" name="templateId" value={templateId} />
      <input type="hidden" name="kitVariantId" value={kitVariantId} />
      <input type="hidden" name="componentVariantId" value={componentVariantId} />
      <button disabled={pending} className={btn("danger", "xs")}>
        إزالة
      </button>
      {state.status === "error" ? <span className="ms-2 text-xs text-rose-700">{state.message}</span> : null}
    </form>
  );
}

export function KitPanel({ templateId, kitVariantId, kitSku, components, candidates, locations, canManage }: Props) {
  const add = useFormAction(setKitComponentAction);
  // مفتاح ثابت لكل محاولة؛ يتجدد بعد كل نتيجة
  const keyRef = useRef<string | null>(null);
  const op = useFormAction(runKitOperationAction, (fd) => {
    keyRef.current ??= newKey();
    fd.set("idempotencyKey", keyRef.current);
  });
  // نتيجة جديدة (نجاح أو فشل) = انتهت المحاولة؛ الإرسال التالي يأخذ مفتاحاً جديداً
  useEffect(() => {
    keyRef.current = null;
  }, [op.state]);
  const [kind, setKind] = useState<"assembly" | "disassembly">("assembly");

  return (
    <div className="space-y-4">
      <div>
        <h3 className="mb-2 text-sm font-semibold">
          مكونات <span className="ltr-value font-mono">{kitSku}</span> (لكل طقم واحد)
        </h3>
        {components.length === 0 ? (
          <p className="rounded-lg bg-ink-50 p-3 text-sm text-ink-500">لا مكونات بعد. أضف مكونات قبل التجميع.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-ink-200 text-ink-500">
                <th className="py-1.5 text-start font-medium">المكوّن</th>
                <th className="py-1.5 text-start font-medium">الكمية</th>
                {canManage ? <th className="py-1.5" /> : null}
              </tr>
            </thead>
            <tbody>
              {components.map((c) => (
                <tr key={c.componentVariantId} className="border-b border-ink-100">
                  <td className="py-1.5">
                    <span className="ltr-value font-mono">{c.sku}</span> <span className="text-xs text-ink-500">{c.label}</span>
                  </td>
                  <td className="py-1.5">
                    <span className="ltr-value">{Number(c.quantity)}</span>
                  </td>
                  {canManage ? (
                    <td className="py-1.5 text-end">
                      <RemoveComponent templateId={templateId} kitVariantId={kitVariantId} componentVariantId={c.componentVariantId} />
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {canManage ? (
        <form onSubmit={add.onSubmit} className="grid gap-3 sm:grid-cols-[1fr_8rem_auto] sm:items-end" key={add.state.status === "ok" ? add.state.at : "add"}>
          <input type="hidden" name="templateId" value={templateId} />
          <input type="hidden" name="kitVariantId" value={kitVariantId} />
          <Field label="مكوّن">
            <select name="componentVariantId" required defaultValue="" className={inputClass}>
              <option value="" disabled>
                — اختر —
              </option>
              {candidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.sku} — {c.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="الكمية">
            <input name="quantity" required inputMode="decimal" defaultValue="1" className={`${inputClass} ltr-value`} />
          </Field>
          <SubmitButton pending={add.pending}>حفظ المكوّن</SubmitButton>
          <div className="sm:col-span-3">
            <FormStatus state={add.state} />
          </div>
        </form>
      ) : null}

      {components.length > 0 ? (
        <form onSubmit={op.onSubmit} className="space-y-3 rounded-2xl bg-canvas/70 p-4 ring-1 ring-ink-900/5">
          <input type="hidden" name="templateId" value={templateId} />
          <input type="hidden" name="kitVariantId" value={kitVariantId} />
          <input type="hidden" name="kind" value={kind} />
          <Segmented
            label="نوع العملية"
            options={[
              { value: "assembly", label: "تجميع" },
              { value: "disassembly", label: "تفكيك" },
            ]}
            value={kind}
            onChange={setKind}
          />
          <p className="text-xs text-ink-500">
            {kind === "assembly"
              ? "يستهلك المكونات من الموقع المصدر وينتج الأطقم في موقع الوجهة — في معاملة واحدة؛ نقص أي مكوّن يرفض العملية كلها."
              : "يستهلك الأطقم من الموقع المصدر ويعيد مكوناتها بنسبها إلى موقع الوجهة — في معاملة واحدة."}
          </p>
          <div key={`${kind}-${op.state.status === "ok" ? op.state.at : ""}`} className="grid gap-3 sm:grid-cols-2">
            <Field label="عدد الأطقم">
              <input name="quantity" required inputMode="decimal" defaultValue="1" className={`${inputClass} ltr-value`} />
            </Field>
            <Field label="المرجع" hint="أمر تجميع أو ملاحظة">
              <input name="reference" className={inputClass} />
            </Field>
            <LocationSelect
              name="sourceLocationId"
              label={kind === "assembly" ? "موقع المكونات" : "موقع الأطقم"}
              locations={locations}
            />
            <LocationSelect
              name="targetLocationId"
              label={kind === "assembly" ? "موقع الأطقم الناتجة" : "موقع المكونات المستعادة"}
              locations={locations}
            />
          </div>
          <FormStatus state={op.state} />
          <SubmitButton pending={op.pending} pendingLabel="جارٍ التنفيذ...">
            {kind === "assembly" ? "تجميع" : "تفكيك"}
          </SubmitButton>
        </form>
      ) : null}
    </div>
  );
}
