"use client";
// محرر خانات نموذج واحد لمتجر واحد (لوحة مالك المنصة):
//   - ترتيب بالسحب والإفلات (وبزرّي أعلى/أسفل للوحة المفاتيح)، ويشمل الخانات المخصصة.
//   - مفاتيح تبديل للظهور والإلزام، والمحمية مقفلة مع سبب القفل.
//   - نقطة «معدّلة» لكل خانة تخالف الافتراضي، وإرجاع لكل خانة وحدها أو للكل.
//   - معاينة حيّة بشكل النموذج الفعلي تتحدث مع كل تعديل قبل الحفظ.
// الحفظ عبر saveFieldSettingsAction نفسه (التحقق والحماية على الخادم)، ويحترم المسودة وتأكيد الأثر.
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { PROTECTION_LABELS, type FormId, type ResolvedField } from "@/core/customization";
import type { ActionState } from "@/lib/action-state";
import { IDLE } from "@/lib/action-state";
import { playCue } from "@/lib/sound";
import { FormStatus } from "@/components/ui/form";
import { btn, inputClass } from "@/components/ui/styles";

type ServerAction = (prev: ActionState, fd: FormData) => Promise<ActionState>;

interface Row {
  readonly f: ResolvedField;
  label: string;
  hidden: boolean;
  required: boolean;
}

const SOURCE_LABELS = { core: "أساسية", attr: "خاصية قطاع", custom: "مخصصة" } as const;
const SOURCE_TONES = {
  core: "bg-ink-900/5 text-ink-600",
  attr: "bg-sky-50 text-sky-700",
  custom: "bg-violet-50 text-violet-700",
} as const;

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

function Switch({
  checked,
  onChange,
  disabled,
  label,
  title,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  label: string;
  title?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={title}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:cursor-not-allowed disabled:opacity-40 ${
        checked ? "bg-brand-500" : "bg-ink-900/15"
      }`}
    >
      <span
        aria-hidden="true"
        className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-[inset-inline-start] duration-150 ${checked ? "start-[1.375rem]" : "start-0.5"}`}
      />
    </button>
  );
}

/** حقل معاينة بشكل الإدخال الفعلي (معطّل). */
function PreviewInput({ f }: { f: ResolvedField }) {
  const cls = `${inputClass} pointer-events-none`;
  const type = f.def?.type;
  if (type === "boolean") {
    return <span className="inline-block size-4 rounded border border-ink-900/20 bg-white" />;
  }
  if (type === "enum" || f.key === "unit" || f.key === "kind" || f.key === "parent_id" || f.key === "category") {
    return (
      <span className={`${cls} flex items-center justify-between text-ink-400`}>
        {f.def?.options?.[0]?.label ?? "اختر…"} <span aria-hidden>▾</span>
      </span>
    );
  }
  return <span className={`${cls} block text-ink-300`}>{type === "date" ? "yyyy-mm-dd" : type === "number" || type === "integer" ? "0" : "…"}</span>;
}

export function FieldSettingsEditor({
  tenantId,
  form,
  formLabel,
  fields,
  action,
  inDraft,
}: {
  tenantId: string;
  form: FormId;
  formLabel: string;
  /** كل خانات النموذج بترتيبها الحالي (الأساسية وخصائص القطاع والمخصصة الفعّالة). */
  fields: readonly ResolvedField[];
  action: ServerAction;
  inDraft: boolean;
}) {
  const router = useRouter();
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
      if (result.status === "ok") router.refresh();
    });
  }

  const preview = rows.filter((r) => !r.hidden);

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_20rem] [&>*]:min-w-0">
      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-card ring-1 ring-ink-900/[0.04]" aria-label={`خانات ${formLabel}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold text-ink-900">{formLabel}</h2>
            <p className="text-xs text-ink-500">اسحب الصف لترتيبه، أو استخدم الأسهم. التسمية الفارغة = الافتراضي.</p>
          </div>
          <span className="flex items-center gap-2 text-xs text-ink-500">
            {modified > 0 ? (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden className="size-2 rounded-full bg-amber-500" /> {modified} معدّلة
                </span>
                <button type="button" onClick={resetAll} className={btn("ghost", "xs")}>
                  إرجاع الكل للافتراضي
                </button>
              </>
            ) : (
              "كل الخانات على الافتراضي"
            )}
          </span>
        </div>
        <p className="sr-only" aria-live="polite">
          {announce}
        </p>
        <ol className="space-y-1.5">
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
                className={`flex flex-wrap items-center gap-3 rounded-xl px-3 py-2.5 ring-1 transition-[background-color,box-shadow] duration-150 ${
                  dragId === f.id ? "bg-brand-50 shadow-card ring-brand-300" : r.hidden ? "bg-canvas/60 ring-ink-900/5" : "bg-white ring-ink-900/[0.06]"
                }`}
              >
                <span className="flex items-center gap-1">
                  <span aria-hidden className="cursor-grab select-none px-1 text-ink-300 active:cursor-grabbing">
                    ⋮⋮
                  </span>
                  <span className="flex flex-col">
                    <button type="button" onClick={() => move(i, i - 1)} disabled={i === 0} aria-label={`رفع «${name}»`} className="px-1 text-[10px] leading-none text-ink-400 hover:text-ink-900 disabled:opacity-30">
                      ▲
                    </button>
                    <button type="button" onClick={() => move(i, i + 1)} disabled={i === rows.length - 1} aria-label={`خفض «${name}»`} className="px-1 text-[10px] leading-none text-ink-400 hover:text-ink-900 disabled:opacity-30">
                      ▼
                    </button>
                  </span>
                </span>
                <span className="min-w-40 flex-1">
                  <span className="flex items-center gap-1.5">
                    {mod ? <span aria-label="معدّلة" title="تختلف عن الافتراضي" className="size-2 shrink-0 rounded-full bg-amber-500" /> : null}
                    <span className={`font-medium ${r.hidden ? "text-ink-400 line-through" : "text-ink-900"}`}>{f.defaultLabel}</span>
                    <span className={`rounded-md px-1.5 py-0.5 text-[10px] ${SOURCE_TONES[f.source]}`}>{SOURCE_LABELS[f.source]}</span>
                  </span>
                  {f.protection ? <span className="mt-0.5 block text-[11px] text-amber-700">🔒 {PROTECTION_LABELS[f.protection]}</span> : null}
                  {isCustom ? <span className="mt-0.5 block text-[11px] text-ink-500">تُعدَّل تسميتها وإلزامها من تبويب «الخانات المخصصة»</span> : null}
                </span>
                {!isCustom ? (
                  <span className="w-44 shrink-0">
                    <input
                      value={r.label}
                      onChange={(e) => update(f.id, { label: e.target.value })}
                      placeholder={f.defaultLabel}
                      maxLength={60}
                      aria-label={`تسمية «${f.defaultLabel}» لهذا المتجر`}
                      className={`${inputClass} py-1.5`}
                    />
                  </span>
                ) : null}
                <span className="flex items-center gap-4">
                  <span className="flex items-center gap-2 text-xs text-ink-600">
                    <Switch
                      checked={!r.hidden}
                      onChange={(v) => update(f.id, { hidden: !v })}
                      disabled={!f.canHide}
                      label={`إظهار «${name}»`}
                      title={f.canHide ? undefined : f.protection ? PROTECTION_LABELS[f.protection] : "تُؤرشف من تبويب الخانات المخصصة"}
                    />
                    ظاهرة
                  </span>
                  <span className="flex items-center gap-2 text-xs text-ink-600">
                    <Switch
                      checked={r.required}
                      onChange={(v) => update(f.id, { required: v })}
                      disabled={!f.canToggleRequired || r.hidden || isCustom}
                      label={`إلزام «${name}»`}
                      title={r.hidden ? "الخانة المخفية ليست إلزامية" : f.canToggleRequired ? undefined : "الإلزام ثابت لهذه الخانة"}
                    />
                    إلزامية
                  </span>
                  <button
                    type="button"
                    onClick={() => resetRow(f.id)}
                    disabled={!mod}
                    aria-label={`إرجاع «${f.defaultLabel}» للافتراضي`}
                    title="إرجاع هذه الخانة للافتراضي"
                    className="rounded-lg px-1.5 py-1 text-sm text-ink-400 hover:bg-ink-900/5 hover:text-ink-900 disabled:invisible"
                  >
                    ↺
                  </button>
                </span>
              </li>
            );
          })}
        </ol>
        <FormStatus state={state} />
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={pending} onClick={() => save(state.status === "confirm" ? state.token : undefined)} className={btn(state.status === "confirm" ? "danger" : "primary", "md")}>
            {pending ? "جارٍ الحفظ…" : state.status === "confirm" ? "تأكيد رغم التحذير" : inDraft ? "حفظ في المسودة" : "حفظ لهذا المتجر"}
          </button>
          <button type="button" disabled={pending} onClick={() => setRows(initialRows(fields))} className={btn("ghost", "sm")}>
            تجاهل التعديلات غير المحفوظة
          </button>
        </div>
      </section>

      <aside className="space-y-3 rounded-2xl bg-white p-4 shadow-card ring-1 ring-ink-900/[0.04] xl:sticky xl:top-20 xl:self-start" aria-label="معاينة حيّة">
        <div>
          <h2 className="font-semibold text-ink-900">معاينة حيّة</h2>
          <p className="text-xs text-ink-500">{inDraft ? "كما سيراه العميل بعد نشر المسودة" : "كما سيراه العميل بعد الحفظ"} — تتحدث مع كل تعديل</p>
        </div>
        <div className="space-y-3 rounded-xl bg-canvas p-3">
          {preview.map((r) => (
            <label key={r.f.id} className="block space-y-1">
              <span className="flex items-center gap-1 text-xs font-medium text-ink-700">
                {r.label.trim() || r.f.defaultLabel}
                {r.required ? <span className="text-rose-600">*</span> : null}
                {r.f.source === "custom" ? <span className="rounded bg-violet-50 px-1 text-[10px] text-violet-700">مخصصة</span> : null}
              </span>
              <PreviewInput f={r.f} />
            </label>
          ))}
          <span className={`${btn("primary", "sm")} pointer-events-none w-full justify-center opacity-80`}>إضافة</span>
        </div>
        {rows.length !== preview.length ? <p className="text-xs text-ink-500">{rows.length - preview.length} خانة مخفية لا تظهر للعميل</p> : null}
      </aside>
    </div>
  );
}
