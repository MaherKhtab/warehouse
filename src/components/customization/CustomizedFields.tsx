"use client";
// يرسم خانات نموذج بعد تطبيق تخصيص المتجر: الترتيب والتسمية والإلزام والإخفاء من resolveForm،
// الخانات الأساسية عبر core (يحددها النموذج نفسه)، وخصائص القطاع والخانات المخصصة تُرسم من تعريفها.
// يتحقق فورياً بنفس دوال الخادم، ويرسل القيم في حقلين مخفيين: attributes وcustom (JSON).
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  CONDITION_CORE,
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
import { isShown } from "@/core/field-rules";
import { validateAttributes, type SectorPreset } from "@/core/presets";
import { More } from "@/components/ui/More";
import { FieldInput } from "@/components/setup/FieldInput";

export type CoreRenderers = Readonly<Record<string, (field: ResolvedField) => ReactNode>>;

interface Props {
  form: FormId;
  preset?: SectorPreset;
  customization: TenantCustomization;
  core?: CoreRenderers;
  /** مصادر الخانات المرسومة (الافتراضي: كلها). */
  only?: readonly FieldSource[];
  /** خانات أساسية تأخذ السطر كله (السعر بخانتيه). */
  wide?: readonly string[];
  /** الأساسي الظاهر (مفتاح خانة أساسية، أو معرّف خاصية مثل attr:part_number)؛ ما عداه يُطوى تحت «خيارات أخرى». الإلزامي والخانات التي أضافها المتجر تبقى ظاهرة. */
  basic?: readonly string[];
  /** ما يلي الأساسي مباشرة، قبل المطوي. */
  after?: ReactNode;
  /** ما يُطوى مع بقية الخانات. */
  extra?: ReactNode;
  /** عمود كامل للخانات الطويلة (الأبعاد). */
  className?: string;
}

/** تسمية الخانة مع علامة الإلزام (للخانات الأساسية المرسومة داخل Field). */
export function fieldLabel(field: ResolvedField, fallback?: string): string {
  const base = field.label !== field.defaultLabel || !fallback ? field.label : fallback;
  return field.required ? `${base} *` : base;
}

export function CustomizedFields({ form, preset, customization, core = {}, only, wide, basic, after, extra, className = "grid gap-3 sm:grid-cols-2" }: Props) {
  const [attrs, setAttrs] = useState<Record<string, unknown>>({});
  const [custom, setCustom] = useState<Record<string, unknown>>({});
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());

  // خانات أساسية قد يعتمد عليها ظهور غيرها (الفئة، الماركة، نوع الموقع): تُقرأ من النموذج نفسه
  const [coreValues, setCoreValues] = useState<Record<string, unknown>>({});
  const box = useRef<HTMLDivElement>(null);
  const watched = customization.customFields.some((f) => f.form === form && f.active && f.rules?.when?.field.startsWith("core:"));
  useEffect(() => {
    const owner = box.current?.closest("form");
    if (!watched || !owner) return;
    const read = () => {
      const fd = new FormData(owner);
      setCoreValues(Object.fromEntries(CONDITION_CORE.map((k) => [`core:${k}`, fd.get(k) ?? undefined])));
    };
    read();
    owner.addEventListener("input", read);
    return () => owner.removeEventListener("input", read);
  }, [watched]);

  const level = formLevel(form);
  const fields = visibleFields(resolveForm(form, preset ? [preset] : [], customization)).filter(
    (f) => !only || only.includes(f.source),
  );
  const effective = preset && level ? customizePreset(preset, level, customization) : null;
  const attrResult = effective && level ? validateAttributes(effective, level, attrs) : null;
  const record = { ...coreValues, ...Object.fromEntries(Object.entries(attrs).map(([k, v]) => [`attr:${k}`, v])) };
  const all = { ...record, ...Object.fromEntries(Object.entries(custom).map(([k, v]) => [`cf:${k}`, v])) };
  const customResult = validateCustomValues(form, customization, custom, { record });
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

  // الوحدة لها قيمة جاهزة دائماً، فإلزامها لا يستدعي إظهارها
  const shownFirst = (f: ResolvedField) => !basic || f.source === "custom" || (f.source === "core" ? basic.includes(f.key) || (f.required && f.key !== "unit") : basic.includes(f.id) || Boolean(f.def?.required));
  const render = (list: readonly ResolvedField[]) => list.map((f) => {
          if (!isShown(f.custom?.rules, all)) return null;
          if (f.source === "core") {
            const draw = core[f.key];
            return draw ? <div key={f.id} className={wide?.includes(f.key) ? "sm:col-span-2" : undefined}>{draw(f)}</div> : null;
          }
          if (!f.def) return null;
          const isCustom = f.source === "custom";
          const values = isCustom ? custom : attrs;
          const errors = isCustom ? customErrors : attrErrors;
          return (
            <div key={f.id} data-when={f.custom?.rules?.when ? "" : undefined} className={f.def.type === "dimensions" ? "sm:col-span-2" : undefined}>
              <FieldInput
                // مفتاح مميز للخانة المخصصة حتى لا يتصادم معرّف عنصرها مع خاصية قطاع
                field={isCustom ? { ...f.def, key: `cf_${f.key}` } : f.def}
                value={values[f.key]}
                error={touched.has(f.id) ? errors[f.key] : undefined}
                onChange={(v) => update(isCustom ? setCustom : setAttrs, f.id, f.key, v)}
              />
            </div>
          );
        });
  const rest = basic ? fields.filter((f) => !shownFirst(f)) : [];
  return (
    <>
      <div ref={box} className="space-y-4">
        <div className={className}>{render(fields.filter(shownFirst))}</div>
        {after}
        {rest.length || extra ? (
          <More>
            <div className={className}>{render(rest)}</div>
            {extra}
          </More>
        ) : null}
      </div>
      {!only || only.includes("attr") ? <input type="hidden" name="attributes" value={JSON.stringify(attrs)} /> : null}
      <input type="hidden" name="custom" value={JSON.stringify(custom)} />
    </>
  );
}
