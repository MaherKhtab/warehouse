// أقسام التعديل اليدوي لزبون واحد: المسودة، الخانات المخصصة، القوالب والنسخ، وسجل التغييرات.
import {
  CUSTOM_FIELD_TYPE_LABELS, FORM_LABELS, conditionSources, type CustomFieldDef, type FormId,
} from "@/core/customization";
import { diffSnapshots, type CustomizationSnapshot, type SnapshotChange } from "@/core/customization-snapshot";
import { changesCount } from "@/core/console/ops";
import { clock, dayLabel } from "@/core/console/when";
import type { EditionDef } from "@/core/editions";
import { describeRules } from "@/core/field-rules";
import { getPreset, isSectorId } from "@/core/presets";
import { galleryFor } from "@/core/template-gallery";
import { REVISION_KIND_LABELS, type AdminDraftView, type CustomizationRevision } from "@/core/services/customization";
import type { CustomizationTemplate } from "@/core/services/customization-templates";
import {
  applyTemplateAction, copyFromTenantAction, createCustomFieldAction, deleteCustomFieldAction, discardDraftAction, publishDraftAction,
  restoreRevisionAction, saveTemplateAction, startDraftAction, toggleCustomFieldAction, updateCustomFieldAction,
} from "@/server/actions/customization";
import { ActionButton, ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { inputClass } from "@/components/ui/styles";
import { RuleFields, type ConditionSource } from "./RuleFields";
import { SayButton } from "./SayButton";

export interface EditTarget {
  site: string;
  tenantId: string;
  name: string;
  edition: EditionDef;
  sectors: readonly string[];
  /** مرجعه في غرفة التحكم، وهل فيها أكثر من موقع: لأزرار «قل» (SayButton). */
  ref: string;
  many: boolean;
}

const Ids = ({ t }: { t: EditTarget }) => (
  <>
    <input type="hidden" name="site" value={t.site} />
    <input type="hidden" name="tenantId" value={t.tenantId} />
  </>
);
const ids = (t: EditTarget) => ({ site: t.site, tenantId: t.tenantId });
const row = "flex flex-wrap items-end gap-3";
const presetsOf = (sectors: readonly string[]) => [...new Set(sectors)].filter(isSectorId).map(getPreset);

function Changes({ items }: { items: readonly SnapshotChange[] }) {
  return <ul className="kx-changes">{items.map((c) => <li key={c.id}>{c.text}</li>)}</ul>;
}

export function DraftBar({ t, draft }: { t: EditTarget; draft: AdminDraftView | null }) {
  if (!draft) {
    return (
      <div className="kx-line">
        <p>كل حفظ هنا يصل إلى {t.name} فوراً. لتغييرات كثيرة تراجعها قبل أن يراها، ابدأ مسودة.</p>
        <ActionButton action={startDraftAction} fields={ids(t)} label="ابدأ مسودة" size="sm" />
      </div>
    );
  }
  const n = draft.changes.length;
  return (
    <section className="kx-panel kx-draft" aria-label="مسودة لم تُنشر">
      <div className="kx-bar">
        <div>
          <h2>مسودة لم تُنشر</h2>
          <p>{n === 0 ? "لا فرق بينها وبين إعداداته الحالية بعد." : `لم يصل ${t.name} بعد: ${n} من التغييرات.`}</p>
        </div>
        <span className="kx-picks">
          <ActionButton action={publishDraftAction} fields={ids(t)} label="انشرها له" size="sm" variant="primary" confirm={`نشر المسودة إلى «${t.name}» الآن؟${draft.warnings.length ? ` عليها ${draft.warnings.length} تحذير معروض في الشريط.` : ""} يمكنك التراجع بعدها من السجل.`} />
          <ActionButton action={discardDraftAction} fields={ids(t)} label="تجاهلها" size="sm" variant="danger" confirm="تجاهل كل ما في المسودة؟ إعدادات الزبون لن تتغيّر." />
        </span>
      </div>
      {draft.warnings.length ? <div className="kx-says warn">{draft.warnings.map((w) => <p key={w.id}>{w.text}</p>)}</div> : null}
      {draft.liveMoved ? <p className="kx-says warn">تغيّرت إعداداته منذ بدأت المسودة. النشر يجعلها مطابقة للمسودة.</p> : null}
      {n ? <details className="in"><summary className="kx-link">ما الذي سيتغيّر</summary><Changes items={draft.changes} /></details> : null}
    </section>
  );
}

function conditionOptions(form: FormId, sectors: readonly string[], fields: readonly CustomFieldDef[], selfKey?: string): ConditionSource[] {
  const yesNo = [{ value: "true", label: "نعم" }, { value: "false", label: "لا" }];
  const kinds = [{ value: "warehouse", label: "مستودع" }, { value: "zone", label: "منطقة" }, { value: "shelf", label: "رف" }, { value: "bin", label: "خانة" }, { value: "container", label: "حاوية" }];
  return conditionSources(form, presetsOf(sectors), { settings: [], customFields: fields }, selfKey).map((s) => ({
    id: s.id,
    label: s.label,
    options: s.key === "kind" && s.source === "core" ? kinds : s.def?.type === "boolean" ? yesNo : s.def?.options,
  }));
}

function CustomField({ t, f, fields, values, inDraft }: { t: EditTarget; f: CustomFieldDef; fields: readonly CustomFieldDef[]; values: number; inDraft: boolean }) {
  const sources = conditionOptions(f.form, t.sectors, fields, f.key);
  return (
    <li className="kx-item">
      <details>
        <summary>
          <b className={f.active ? undefined : "kx-dim"}>{f.label}</b>
          <span className="kx-tag">{CUSTOM_FIELD_TYPE_LABELS[f.type]}</span>
          {f.required ? <span className="kx-tag gold">إلزامية</span> : null}
          {f.active ? null : <span className="kx-tag warn">مؤرشفة</span>}
          {f.rules ? <span className="kx-dim">{describeRules(f.type, f.rules, (id) => sources.find((s) => s.id === id)?.label ?? id)}</span> : null}
          <span className="end">{values ? `${values} قيمة محفوظة` : "بلا قيم بعد"}</span>
        </summary>
        <div className="body">
          <ActionForm action={updateCustomFieldAction} submitLabel="احفظ" resetOnSuccess={false} className={row}>
            <Ids t={t} />
            <input type="hidden" name="fieldId" value={f.id} />
            <Field label="التسمية"><input name="label" defaultValue={f.label} required maxLength={60} className={inputClass} /></Field>
            <Field label="الترتيب"><input name="sortOrder" type="number" min={0} max={100000} defaultValue={f.sortOrder} className={`${inputClass} ltr-value w-28`} /></Field>
            {f.type === "select" ? (
              <Field label="الخيارات، كل خيار في سطر">
                <textarea name="options" rows={3} defaultValue={f.options.map((o) => (o.label === o.value ? o.value : `${o.value}|${o.label}`)).join("\n")} className={inputClass} />
              </Field>
            ) : null}
            <RuleFields type={f.type} rules={f.rules} sources={sources} />
            {f.type !== "boolean" ? <label className="kx-check"><input type="checkbox" name="required" defaultChecked={f.required} />إلزامية</label> : null}
          </ActionForm>
          <div className="kx-picks">
            <ActionButton action={toggleCustomFieldAction} fields={{ ...ids(t), fieldId: f.id, active: String(!f.active) }} label={f.active ? "أرشفها (تختفي وتبقى قيمها)" : "أعد تفعيلها"} size="sm" />
            <ActionButton
              action={deleteCustomFieldAction}
              fields={{ ...ids(t), fieldId: f.id }}
              label={inDraft ? "أزلها من المسودة" : "احذفها نهائياً"}
              variant="danger"
              size="sm"
              confirm={inDraft ? `إزالة «${f.label}» من المسودة؟ عند النشر تُؤرشف عند الزبون وتبقى قيمها.` : `حذف «${f.label}» نهائياً مع ${values} قيمة محفوظة عند ${t.name}؟ لا يمكن التراجع.`}
            />
          </div>
        </div>
      </details>
    </li>
  );
}

export function CustomTab({ t, form, fields, values, inDraft }: { t: EditTarget; form: FormId; fields: readonly CustomFieldDef[]; values: ReadonlyMap<string, number>; inDraft: boolean }) {
  return (
    <div className="kx-duo">
      <section className="kx-panel">
        <h2>خانات {t.name} المخصصة في {FORM_LABELS[form]}</h2>
        {fields.length ? (
          <ul>{fields.map((f) => <CustomField key={`${f.id}:${JSON.stringify(f.rules ?? {})}`} t={t} f={f} fields={fields} values={values.get(`${f.form}/${f.key}`) ?? 0} inDraft={inDraft} />)}</ul>
        ) : (
          <div className="kx-empty"><p>لا خانات مخصصة في هذا النموذج. أضف أول خانة من هنا، أو قل في المحادثة: «ضيف خانة رقم الشاسيه».</p></div>
        )}
      </section>
      <section className="kx-panel sticky">
        <h2>خانة جديدة</h2>
        <div className="in">
          <ActionForm action={createCustomFieldAction} submitLabel="أضف الخانة">
            <Ids t={t} />
            <input type="hidden" name="form" value={form} />
            <Field label="اسمها كما يراه الزبون"><input name="label" required maxLength={60} className={inputClass} placeholder="مرجع المورد" /></Field>
            <RuleFields sources={conditionOptions(form, t.sectors, fields)} />
            <input type="hidden" name="sortOrder" value={1000} />
            <label className="kx-check"><input type="checkbox" name="required" />إلزامية عند الإدخال</label>
          </ActionForm>
        </div>
      </section>
    </div>
  );
}

export function TemplatesTab({
  t, templates, live, hasDraft, others, copyFrom, source,
}: {
  t: EditTarget;
  templates: readonly CustomizationTemplate[];
  live: CustomizationSnapshot;
  hasDraft: boolean;
  others: readonly { tenantId: string; no: number; name: string }[];
  copyFrom: string | null;
  source: { sectors: string[]; snapshot: CustomizationSnapshot } | null;
}) {
  const from = others.find((o) => o.tenantId === copyFrom);
  const diff = source ? diffSnapshots(live, source.snapshot, presetsOf([...t.sectors, ...source.sectors]), t.edition) : [];
  const keep = <label className="kx-check"><input type="checkbox" name="keepFeatures" />أبقِ ميزاته كما هي</label>;
  return (
    <div className="kx-duo">
      <div className="kx-stack">
        <section className="kx-panel">
          <h2>قوالب المهن الجاهزة</h2>
          <ul>
            {galleryFor(t.edition.id).map((g) => (
              <li key={g.id} className="kx-wish">
                <div><b>{g.name}</b><p>{g.about}</p></div>
                <SayButton say={`طبّق قالب ${g.name}`} target={t.ref} many={t.many}>طبّقه</SayButton>
              </li>
            ))}
          </ul>
        </section>
        <section className="kx-panel">
          <h2>قوالبك المحفوظة</h2>
          {templates.length === 0 ? (
            <div className="kx-empty"><p>لم تحفظ قالباً بعد. احفظ إعدادات هذا الزبون كأول قالب.</p></div>
          ) : (
            <ul>
              {templates.map((x) => {
                const changes = diffSnapshots(live, x.snapshot, presetsOf([...t.sectors, ...x.sectors]), t.edition);
                const fits = x.sectors.length === 0 || x.sectors.some((s) => t.sectors.includes(s));
                return (
                  <li key={x.id} className="kx-item">
                    <details>
                      <summary>
                        <b>{x.name}</b>
                        {fits ? null : <span className="kx-tag warn">لقطاع آخر</span>}
                        <span className="end">{changes.length ? `يغيّر ${changesCount(changes.length)}` : "مطابق له"}</span>
                      </summary>
                      <div className="body">
                        {x.description ? <p>{x.description}</p> : null}
                        {changes.length ? <Changes items={changes} /> : null}
                        {changes.length ? (
                          <ActionForm action={applyTemplateAction} submitLabel={hasDraft ? "ضعه مكان المسودة" : "ضعه في مسودة"} resetOnSuccess={false} className={row}>
                            <Ids t={t} />
                            <input type="hidden" name="templateId" value={x.id} />
                            {keep}
                          </ActionForm>
                        ) : null}
                      </div>
                    </details>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        <section className="kx-panel">
          <h2>انسخ إعدادات زبون آخر</h2>
          <div className="in kx-stack">
            <form method="get" className={row}>
              <input type="hidden" name="tab" value="templates" />
              <Field label="من زبون">
                <select name="copyFrom" defaultValue={copyFrom ?? ""} className={inputClass} required>
                  <option value="" disabled>اختر…</option>
                  {others.map((o) => <option key={o.tenantId} value={o.tenantId}>{o.no} — {o.name}</option>)}
                </select>
              </Field>
              <button className="kx-btn sm">اعرض الفروق</button>
            </form>
            {source && from ? (
              diff.length === 0 ? <p>إعدادات {from.name} مطابقة له.</p> : (
                <>
                  <Changes items={diff} />
                  <ActionForm action={copyFromTenantAction} submitLabel={hasDraft ? "ضعها مكان المسودة" : "انسخها إلى مسودة"} resetOnSuccess={false} className={row}>
                    <Ids t={t} />
                    <input type="hidden" name="sourceId" value={from.tenantId} />
                    {keep}
                  </ActionForm>
                </>
              )
            ) : <p className="kx-dim">تُنسخ الإعدادات وحدها، ولا تُنسخ أي بيانات.</p>}
          </div>
        </section>
      </div>
      <section className="kx-panel sticky">
        <h2>احفظ إعداداته كقالب</h2>
        <div className="in">
          <ActionForm action={saveTemplateAction} submitLabel="احفظ القالب">
            <Ids t={t} />
            <Field label="اسم القالب"><input name="name" required maxLength={80} className={inputClass} placeholder="متجر ألبسة" /></Field>
            <Field label="وصف قصير (اختياري)"><input name="description" maxLength={300} className={inputClass} /></Field>
            {hasDraft ? (
              <Field label="من"><select name="source" defaultValue="draft" className={inputClass}><option value="draft">المسودة</option><option value="live">إعداداته الحالية</option></select></Field>
            ) : null}
            <label className="kx-check"><input type="checkbox" name="replace" />استبدل قالباً بالاسم نفسه</label>
          </ActionForm>
        </div>
      </section>
    </div>
  );
}

export function HistoryTab({ t, revisions, now }: { t: EditTarget; revisions: readonly CustomizationRevision[]; now: Date }) {
  const seq = new Map(revisions.map((r) => [r.id, r.seq]));
  return (
    <section className="kx-panel">
      <h2>كل ما تغيّر عند {t.name}</h2>
      {revisions.length === 0 ? <div className="kx-empty"><p>لا تغييرات بعد. أي حفظ أو أمر سيظهر هنا ويمكن التراجع عنه.</p></div> : (
        <ol>
          {revisions.map((r, i) => {
            const from = r.restoredFrom ? seq.get(r.restoredFrom) : undefined;
            return (
              <li key={r.id} className="kx-item">
                <details>
                  <summary>
                    <b>{r.summary}</b>
                    <span className="kx-tag">{REVISION_KIND_LABELS[r.kind]}{from ? ` من #${from}` : ""}</span>
                    {i === 0 ? <span className="kx-tag ok">الحالية</span> : null}
                    <span className="end">{dayLabel(r.createdAt, now)} {clock(r.createdAt)}</span>
                  </summary>
                  <div className="body">
                    {r.command ? <p>قلت: «{r.command}»</p> : null}
                    <Changes items={r.changes} />
                    {r.actor ? <p className="kx-dim">بواسطة <span dir="ltr">{r.actor}</span>، المراجعة #{r.seq}</p> : null}
                    <div className="kx-picks">
                      <ActionButton
                        action={restoreRevisionAction}
                        fields={{ ...ids(t), revisionId: r.id, point: "before" }}
                        label={i === 0 ? "تراجع عن هذا التغيير" : "ارجع إلى ما قبله"}
                        size="sm"
                        variant={i === 0 ? "secondary" : "danger"}
                        confirm={i === 0 ? "التراجع عن آخر تغيير؟ لا تُحذف أي قيمة محفوظة." : `الرجوع إلى ما قبل المراجعة #${r.seq}؟ يلغي هذا كل ما تغيّر بعدها أيضاً.`}
                      />
                      {i > 0 ? <ActionButton action={restoreRevisionAction} fields={{ ...ids(t), revisionId: r.id, point: "after" }} label="أعد هذه النسخة" size="sm" confirm={`إعادة إعداداته كما كانت بعد المراجعة #${r.seq}؟`} /> : null}
                    </div>
                  </div>
                </details>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
