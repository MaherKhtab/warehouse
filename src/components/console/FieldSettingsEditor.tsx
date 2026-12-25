"use client";
// محرر خانات نموذج واحد لمتجر واحد (لوحة مالك المنصة):
//   - ترتيب بالسحب والإفلات (وبزرّي أعلى/أسفل للوحة المفاتيح)، ويشمل الخانات المخصصة.
//   - مفاتيح تبديل للظهور والإلزام، والمحمية مقفلة مع سبب القفل.
//   - نقطة «معدّلة» لكل خانة تخالف الافتراضي، وإرجاع لكل خانة وحدها أو للكل.
//   - معاينة حيّة بشكل النموذج الفعلي تتحدث مع كل تعديل قبل الحفظ.
// الحفظ عبر saveFieldSettingsAction نفسه (التحقق والحماية على الخادم)، ويحترم المسودة وتأكيد الأثر.
import { useMemo, useState, useTransition } from "react";
import type { EditionId } from "@/core/editions";
import { PROTECTION_LABELS, type FormId, type ResolvedField } from "@/core/customization";
import type { ActionState } from "@/lib/action-state";
import { IDLE } from "@/lib/action-state";
import { playCue } from "@/lib/sound";
import { FormStatus } from "@/components/ui/form";
import { KxIcon } from "./icons";
import { Switch } from "./Switch";

type ServerAction = (prev: ActionState, fd: FormData) => Promise<ActionState>;

interface Row {
  readonly f: ResolvedField;
  label: string;
  hidden: boolean;
  required: boolean;
}

const SOURCE_LABELS = { core: "أساسية", attr: "خاصية قطاع", custom: "مخصصة" } as const;
function initialRows(fields: readonly ResolvedField[]): Row[] {
  return fields.map((f) => ({ f, label: f.label === f.defaultLabel ? "" : f.label, hidden: f.hidden, required: f.required }));
}

/** ترتيب الافتراضي (للمقارنة: الترتيب المطابق للافتراضي لا يُخزَّن). */
function defaultSequence(fields: readonly ResolvedField[]): string[] {
  return [...fields].sort((a, b) => a.defaultOrder - b.defaultOrder || a.id.localeCompare(b.id)).map((f) => f.id);
}

function isModified(r: Row, index: number, defaultIndex: number): boolean {
  if (r.f.source === "custom") return index !== defaultIndex;
  return r.label.trim() !== "" && r.label.trim() !== r.f.defaultLabel
    ? true
    : r.hidden !== false || r.required !== r.f.defaultRequired || index !== defaultIndex;
}

/** حقل معاينة بشكل الإدخال الفعلي (معطّل). */
function PreviewInput({ f }: { f: ResolvedField }) {
  const type = f.def?.type;
  if (type === "boolean") return <span className="kx-fake box" />;
  if (type === "enum" || ["unit", "kind", "parent_id", "category"].includes(f.key)) {
    return (
      <span className="kx-fake">
        {f.def?.options?.[0]?.label ?? "اختر…"}
        <KxIcon name="down" />
      </span>
    );
  }
  return <span className="kx-fake">{type === "date" ? "التاريخ" : type === "number" || type === "integer" ? "0" : ""}</span>;
}

export function FieldSettingsEditor({
  site,
  tenantId,
  form,
  formLabel,
  fields,
  action,
  inDraft,
}: {
  site: EditionId;
  tenantId: string;
  form: FormId;
  formLabel: string;
  /** كل خانات النموذج بترتيبها الحالي (الأساسية وخصائص القطاع والمخصصة الفعّالة). */
  fields: readonly ResolvedField[];
  action: ServerAction;
  inDraft: boolean;
}) {
  const [rows, setRows] = useState<Row[]>(() => initialRows(fields));
  const [dragId, setDragId] = useState<string | null>(null);
  const [state, setState] = useState<ActionState>(IDLE);
  const [announce, setAnnounce] = useState("");
  const [pending, startTransition] = useTransition();
  const defaults = useMemo(() => defaultSequence(fields), [fields]);
  const defaultIndex = (id: string) => defaults.indexOf(id);
  const modified = rows.filter((r, i) => isModified(r, i, defaultIndex(r.f.id))).length;

  function update(id: string, patch: Partial<Omit<Row, "f">>) {
    setRows((prev) => prev.map((r) => (r.f.id === id ? { ...r, ...patch, ...(patch.hidden ? { required: false } : {}) } : r)));
    setState(IDLE);
  }

  function move(from: number, to: number) {
    if (to < 0 || to >= rows.length || from === to) return;
    setRows((prev) => {
      const next = [...prev];
      const [item] = next.splice(from, 1);
      if (item) next.splice(to, 0, item);
      return next;
    });
    const name = rows[from]?.label || rows[from]?.f.defaultLabel;
    setAnnounce(`«${name}» في الموضع ${to + 1}`);
    setState(IDLE);
  }

  function resetRow(id: string) {
    setRows((prev) => {
      const r = prev.find((x) => x.f.id === id);
      if (!r) return prev;
      const reset: Row = { f: r.f, label: "", hidden: false, required: r.f.defaultRequired };
      const without = prev.filter((x) => x.f.id !== id);
      // يعود إلى موضعه الافتراضي بين الخانات الأخرى
      const di = defaultIndex(id);
      let at = without.findIndex((x) => defaultIndex(x.f.id) > di);
      if (at < 0) at = without.length;
      without.splice(at, 0, reset);
      return without;
    });
    setState(IDLE);
  }

  function resetAll() {
    const byId = new Map(fields.map((f) => [f.id, f]));
    setRows(defaults.map((id) => byId.get(id)).filter((f): f is ResolvedField => Boolean(f)).map((f) => ({ f, label: "", hidden: false, required: f.defaultRequired })));
    setState(IDLE);
  }

  function save(confirmToken?: string) {
    const fd = new FormData();
    fd.set("site", site);
    fd.set("tenantId", tenantId);
    fd.set("form", form);
    if (confirmToken) fd.set("confirmToken", confirmToken);
    // الترتيب المطابق للافتراضي لا يُخزَّن؛ غير ذلك: موضع كل خانة × 10
    const sameOrder = rows.every((r, i) => defaults[i] === r.f.id);
    rows.forEach((r, i) => {
      const order = sameOrder ? r.f.defaultOrder : (i + 1) * 10;
      if (r.f.source === "custom") {
        if (!sameOrder && r.f.custom) fd.append("customOrder", `${r.f.custom.id}=${order}`);
        if (sameOrder && r.f.custom && r.f.custom.sortOrder !== r.f.defaultOrder) fd.append("customOrder", `${r.f.custom.id}=${r.f.defaultOrder}`);
        return;
      }
      const k = r.f.id;
      fd.append("fields", k);
      if (r.hidden) fd.set(`hidden.${k}`, "on");
      fd.set(`required.${k}`, r.required === r.f.defaultRequired ? "" : r.required ? "yes" : "no");
      fd.set(`label.${k}`, r.label.trim());
      fd.set(`order.${k}`, String(order));
    });
    startTransition(async () => {
      const result = await action(IDLE, fd);
      setState(result);
      playCue(result.status === "ok" ? "success" : "error");
    });
  }

  const preview = rows.filter((r) => !r.hidden);

  return (
    <div className="kx-duo">
      <section className="kx-panel" aria-label={`خانات ${formLabel}`}>
        <div className="kx-bar">
          <div>
            <h2>{formLabel}</h2>
            <p>اسحب الصف لترتيبه أو استعمل السهمين. اترك التسمية فارغة لتبقى كما هي.</p>
          </div>
          {modified > 0 ? <button type="button" onClick={resetAll} className="kx-btn sm">أعد {modified} إلى الافتراضي</button> : null}
        </div>
        <p className="sr-only" aria-live="polite">{announce}</p>
        <ol>
          {rows.map((r, i) => {
            const f = r.f;
            const isCustom = f.source === "custom";
            const mod = isModified(r, i, defaultIndex(f.id));
            const name = r.label.trim() || f.defaultLabel;
            return (
              <li
                key={f.id}
                draggable
                onDragStart={(e) => {
                  setDragId(f.id);
                  e.dataTransfer.effectAllowed = "move";
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  const from = rows.findIndex((x) => x.f.id === dragId);
                  if (from >= 0 && from !== i) move(from, i);
                }}
                onDragEnd={() => setDragId(null)}
                className={`kx-field ${dragId === f.id ? "drag" : ""} ${r.hidden ? "hid" : ""}`}
              >
                <span className="move">
                  <KxIcon name="grip" />
                  <button type="button" onClick={() => move(i, i - 1)} disabled={i === 0} aria-label={`ارفع «${name}»`}><KxIcon name="up" /></button>
                  <button type="button" onClick={() => move(i, i + 1)} disabled={i === rows.length - 1} aria-label={`أنزل «${name}»`}><KxIcon name="down" /></button>
                </span>
                <div className="what">
                  <b>{f.defaultLabel}</b>
                  {f.source !== "core" ? <span className="kx-tag">{SOURCE_LABELS[f.source]}</span> : null}
                  {mod ? <span className="kx-tag gold">معدّلة</span> : null}
                  {f.protection ? <p><KxIcon name="lock" />{PROTECTION_LABELS[f.protection]}</p> : null}
                  {isCustom ? <p>تسميتها وإلزامها من «الخانات المخصصة»</p> : null}
                </div>
                {!isCustom ? (
                  <input className="kx-input" value={r.label} onChange={(e) => update(f.id, { label: e.target.value })} placeholder={f.defaultLabel} maxLength={60} aria-label={`تسمية «${f.defaultLabel}» عند هذا الزبون`} />
                ) : <span />}
                <span className="toggles">
                  <span>
                    <Switch checked={!r.hidden} onChange={(v) => update(f.id, { hidden: !v })} disabled={!f.canHide} label={`إظهار «${name}»`} title={f.canHide ? undefined : f.protection ? PROTECTION_LABELS[f.protection] : "تُؤرشف من «الخانات المخصصة»"} />
                    ظاهرة
                  </span>
                  <span>
                    <Switch checked={r.required} onChange={(v) => update(f.id, { required: v })} disabled={!f.canToggleRequired || r.hidden || isCustom} label={`إلزام «${name}»`} title={r.hidden ? "الخانة المخفية ليست إلزامية" : f.canToggleRequired ? undefined : "الإلزام ثابت لهذه الخانة"} />
                    إلزامية
                  </span>
                  <button type="button" onClick={() => resetRow(f.id)} disabled={!mod} aria-label={`أعد «${f.defaultLabel}» إلى الافتراضي`} title="أعدها إلى الافتراضي" className="kx-btn bare sm"><KxIcon name="undo" /></button>
                </span>
              </li>
            );
          })}
        </ol>
        <div className="kx-foot">
          <FormStatus state={state} />
          <button type="button" disabled={pending} onClick={() => save(state.status === "confirm" ? state.token : undefined)} className="kx-btn gold">
            {pending ? "يُحفظ…" : state.status === "confirm" ? "احفظ رغم التحذير" : inDraft ? "احفظ في المسودة" : "احفظ عند هذا الزبون"}
          </button>
          <button type="button" disabled={pending} onClick={() => setRows(initialRows(fields))} className="kx-btn bare">تجاهل ما لم يُحفظ</button>
        </div>
      </section>

      <aside className="kx-panel sticky" aria-label="معاينة حيّة">
        <h2>كما سيراه الزبون</h2>
        <div className="in kx-preview">
          {preview.map((r) => (
            <div key={r.f.id}>
              <span>{r.label.trim() || r.f.defaultLabel}{r.required ? <i> *</i> : null}</span>
              <PreviewInput f={r.f} />
            </div>
          ))}
          {rows.length !== preview.length ? <p className="kx-dim">{rows.length - preview.length} خانة مخفية لا يراها</p> : null}
        </div>
      </aside>
    </div>
  );
}
