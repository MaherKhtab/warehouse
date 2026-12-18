"use client";
// يرسم خانات نموذج بعد تطبيق تخصيص المتجر: الترتيب والتسمية والإلزام والإخفاء من resolveForm،
// الخانات الأساسية عبر core (يحددها النموذج نفسه)، وخصائص القطاع والخانات المخصصة تُرسم من تعريفها.
// يتحقق فورياً بنفس دوال الخادم، ويرسل القيم في حقلين مخفيين: attributes وcustom (JSON).
import { useState, type ReactNode } from "react";
import {
  customizePreset,
  formLevel,
  resolveForm,
  validateCustomValues,
  visibleFields,
  type FieldSource,
  type FormId,
  type ResolvedField,
  type TenantCustomization,
} from "@/core/customization";
import { validateAttributes, type SectorPreset } from "@/core/presets";
import { FieldInput } from "@/components/setup/FieldInput";

export type CoreRenderers = Readonly<Record<string, (field: ResolvedField) => ReactNode>>;

interface Props {
  form: FormId;
  preset?: SectorPreset;
  customization: TenantCustomization;
  core?: CoreRenderers;
  /** مصادر الخانات المرسومة (الافتراضي: كلها). */
  only?: readonly FieldSource[];
  /** عمود كامل للخانات الطويلة (الأبعاد). */
  className?: string;
}

/** تسمية الخانة مع علامة الإلزام (للخانات الأساسية المرسومة داخل Field). */
export function fieldLabel(field: ResolvedField, fallback?: string): string {
  const base = field.label !== field.defaultLabel || !fallback ? field.label : fallback;
  return field.required ? `${base} *` : base;
}

export function CustomizedFields({ form, preset, customization, core = {}, only, className = "grid gap-3 sm:grid-cols-2" }: Props) {
  const [attrs, setAttrs] = useState<Record<string, unknown>>({});
  const [custom, setCustom] = useState<Record<string, unknown>>({});
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());

  const level = formLevel(form);
  const fields = visibleFields(resolveForm(form, preset ? [preset] : [], customization)).filter(
    (f) => !only || only.includes(f.source),
  );
  const effective = preset && level ? customizePreset(preset, level, customization) : null;
  const attrResult = effective && level ? validateAttributes(effective, level, attrs) : null;
  const customResult = validateCustomValues(form, customization, custom);
  const attrErrors = attrResult && !attrResult.ok ? Object.fromEntries(attrResult.issues.map((i) => [i.key, i.message])) : {};
  const customErrors = !customResult.ok ? Object.fromEntries(customResult.issues.map((i) => [i.key, i.message])) : {};

  function update(set: typeof setAttrs, id: string, key: string, v: unknown) {
    setTouched((prev) => new Set(prev).add(id));
    set((prev) => {
      const next = { ...prev };
      if (v === undefined || v === "" || v === false) delete next[key];
      else next[key] = v;
      return next;
    });
  }

  return (
    <>
      <div className={className}>
        {fields.map((f) => {
          if (f.source === "core") {
            const render = core[f.key];
            return render ? <div key={f.id}>{render(f)}</div> : null;
          }
          if (!f.def) return null;
          const isCustom = f.source === "custom";
          const values = isCustom ? custom : attrs;
          const errors = isCustom ? customErrors : attrErrors;
          return (
            <div key={f.id} className={f.def.type === "dimensions" ? "sm:col-span-2" : undefined}>
              <FieldInput
                // مفتاح مميز للخانة المخصصة حتى لا يتصادم معرّف عنصرها مع خاصية قطاع
                field={isCustom ? { ...f.def, key: `cf_${f.key}` } : f.def}
                value={values[f.key]}
                error={touched.has(f.id) ? errors[f.key] : undefined}
                onChange={(v) => update(isCustom ? setCustom : setAttrs, f.id, f.key, v)}
              />
            </div>
          );
        })}
      </div>
      {!only || only.includes("attr") ? <input type="hidden" name="attributes" value={JSON.stringify(attrs)} /> : null}
      <input type="hidden" name="custom" value={JSON.stringify(custom)} />
    </>
  );
}
