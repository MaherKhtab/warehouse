"use client";
// قواعد خانة مخصصة في التعديل اليدوي: نوعها (عند الإنشاء)، حدود قيمتها وصيغتها، ومتى تظهر. تُرسل في الحقل rules.
import { useState } from "react";
import { CUSTOM_FIELD_TYPE_LABELS, CUSTOM_FIELD_TYPES, type CustomFieldType } from "@/core/customization";
import { FIELD_FORMAT_LABELS, type FieldRules } from "@/core/field-rules";

export interface ConditionSource {
  id: string;
  label: string;
  /** غائبة = نص حر (الفئة، الماركة). */
  options?: readonly { value: string; label: string }[];
}

export function RuleFields({ type: fixed, rules, sources }: { type?: CustomFieldType; rules?: FieldRules; sources: readonly ConditionSource[] }) {
  const [type, setType] = useState<CustomFieldType>(fixed ?? "text");
  const [limits, setLimits] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(rules ?? {}).filter(([k]) => k !== "when").map(([k, v]) => [k, String(v)])),
  );
  const [field, setField] = useState(rules?.when?.field ?? "");
  const [values, setValues] = useState<readonly string[]>(rules?.when?.in ?? []);
  const source = sources.find((s) => s.id === field);
  const limit = (key: string, label: string, kind: "number" | "date") => (
    <label>
      <span>{label}</span>
      <input className="kx-input" type={kind} lang="en" step="any" value={limits[key] ?? ""} onChange={(e) => setLimits({ ...limits, [key]: e.target.value })} />
    </label>
  );
  const out = { ...Object.fromEntries(Object.entries(limits).filter(([, v]) => v !== "")), ...(field ? { when: { field, in: values } } : {}) };
  return (
    <div className="kx-rules">
      <input type="hidden" name="rules" value={JSON.stringify(out)} />
      {fixed ? null : (
        <label>
          <span>نوعها (لا يتغيّر بعد الإضافة)</span>
          <select name="type" className="kx-input" value={type} onChange={(e) => { setType(e.target.value as CustomFieldType); setLimits({}); }}>
            {CUSTOM_FIELD_TYPES.map((x) => <option key={x} value={x}>{CUSTOM_FIELD_TYPE_LABELS[x]}</option>)}
          </select>
        </label>
      )}
      {!fixed && type === "select" ? (
        <label>
          <span>الخيارات، كل خيار في سطر</span>
          <textarea name="options" rows={3} required className="kx-input tall" placeholder={"ممتاز\nجيد"} />
        </label>
      ) : null}
      {type === "number" || type === "integer" ? <div className="two">{limit("min", "أقل قيمة", "number")}{limit("max", "أكبر قيمة", "number")}</div> : null}
      {type === "date" ? <div className="two">{limit("from", "لا يسبق", "date")}{limit("to", "لا يتجاوز", "date")}</div> : null}
      {type === "text" ? (
        <>
          <label>
            <span>ما المقبول فيها</span>
            <select className="kx-input" value={limits.format ?? ""} onChange={(e) => setLimits({ ...limits, format: e.target.value })}>
              <option value="">أي نص</option>
              {Object.entries(FIELD_FORMAT_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          <div className="two">{limit("min", "أقل عدد أحرف", "number")}{limit("max", "أكثر عدد أحرف", "number")}</div>
        </>
      ) : null}
      {sources.length ? (
        <label>
          <span>متى تظهر</span>
          <select className="kx-input" value={field} onChange={(e) => { setField(e.target.value); setValues([]); }}>
            <option value="">دائماً</option>
            {sources.map((s) => <option key={s.id} value={s.id}>فقط حين «{s.label}» تساوي…</option>)}
          </select>
        </label>
      ) : null}
      {source?.options ? (
        <div className="picks" role="group" aria-label={`قيم «${source.label}»`}>
          {source.options.map((o) => (
            <label key={o.value} className="kx-check">
              <input type="checkbox" checked={values.includes(o.value)} onChange={(e) => setValues(e.target.checked ? [...values, o.value] : values.filter((v) => v !== o.value))} />
              {o.label}
            </label>
          ))}
        </div>
      ) : source ? (
        <label>
          <span>القيم، كل قيمة في سطر</span>
          <textarea className="kx-input tall" rows={2} value={values.join("\n")} onChange={(e) => setValues(e.target.value.split("\n"))} placeholder="أغذية" />
        </label>
      ) : null}
    </div>
  );
}
