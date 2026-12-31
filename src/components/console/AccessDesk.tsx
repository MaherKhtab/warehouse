"use client";
// مكتب الدخول: نموذج «زبون جديد»، ثم بطاقة التسليم (تظهر مرة واحدة)، ثم نسخ التطبيقات وإدارتها.
import Link from "next/link";
import { useState, useTransition, type FormEvent } from "react";
import { ALHADI_NAME } from "@/core/alhadi";
import type { EditionId } from "@/core/editions";
import { isAppId, type AppId } from "@/core/license/app-certificate";
import type { AppLicenseOp, Term } from "@/core/services/app-licenses";
import { suggestPassword } from "@/core/suggest-password";
import { appLicenseOpAction, approveTrialAction, createAccessAction, newAppPasswordAction, renewAppAction, type AppsResult, type Handover } from "@/server/actions/apps";
import { KxIcon } from "./icons";

export interface LicenseRow {
  id: string; no: string; href: string; line: string; app: string; name: string; store: string; email: string | null; whatsapp: string | null; status: string; tone: string;
  started: boolean; suspended: boolean; device: string | null; until: string; seen: string;
  /** null: تطبيق بلا قوالب. */
  templates: boolean | null;
}
interface Links { site: string | null; shared: boolean; apps: Readonly<Record<AppId, string | null>> }
interface Props { firstPassword: string; sites: readonly { id: EditionId; name: string; trades: readonly { id: string; name: string }[] }[]; links: Links; licenses: readonly LicenseRow[] }

const APPS = [{ id: "app:warehouse", name: "تطبيق المستودع" }, { id: "app:accounting", name: "تطبيق المحاسبة" }, { id: "app:alhadi", name: ALHADI_NAME }] as const;
const SECTION_PATH: Readonly<Partial<Record<EditionId, string>>> = { warehouse: "/almustawda", homeware: "/manzili", accounting: "/kairos-accounting" };

/** رابط ما يفتحه الزبون: تنزيل التطبيق، أو موقع قسمه. رابط المواقع المنفصلة الأخرى غير معروف هنا. */
function linkFor(target: string, links: Links, home: EditionId | undefined): string | null {
  const [kind, id] = target.split(":") as [string, EditionId];
  if (kind === "app") return isAppId(id) ? links.apps[id] : null;
  if (!links.site) return null;
  return links.shared ? `${links.site}${SECTION_PATH[id]}` : id === home ? links.site : null;
}

function messageFor(h: Handover, label: string, link: string | null): string {
  const app = h.target.startsWith("app:");
  return [
    `مرحباً ${h.name}، ${app ? "نسختك من" : "حسابك في"} ${label} جاهز${app ? "ة" : ""}.`,
    link ? `${app ? "التنزيل" : "الرابط"}: ${link}` : null,
    `البريد: ${h.email}`,
    h.password ? `كلمة المرور: ${h.password}` : "كلمة المرور: كلمتك الحالية نفسها",
    h.template ? `جهّزناه على قالب «${h.template}»: خانات مهنتك بانتظارك.` : null,
    app ? "عند أول تشغيل فقط يلزم الإنترنت، وبعدها يعمل التطبيق بلا إنترنت. كلمة المرور لجهاز واحد." : null,
  ].filter(Boolean).join("\n");
}

const TERMS = [["35", "شهر (35 يوماً)"], ["7", "أسبوع"], ["3", "3 أيام"], ["90", "ثلاثة أشهر"], ["365", "سنة"], ["forever", "دائمة"], ["custom", "مدة أخرى…"]] as const;

/** قرار المدة: عدد أيام، أو دائمة. forever=false للتجربة (تُمدَّد بالأيام فقط). */
function TermPicker({ onChange, forever = true, first = "35" }: { onChange: (days: Term) => void; forever?: boolean; first?: string }) {
  const [pick, setPick] = useState(first);
  const [custom, setCustom] = useState("10");
  const say = (p: string, c: string) => onChange(p === "forever" ? null : Math.floor(Number(p === "custom" ? c : p)) || 0);
  return (
    <span className="kx-picks">
      <select aria-label="المدة" className="kx-input" value={pick} onChange={(e) => { setPick(e.target.value); say(e.target.value, custom); }}>
        {TERMS.filter(([v]) => forever || v !== "forever").map(([v, label]) => <option key={v} value={v}>{label}</option>)}
      </select>
      {pick === "custom" ? <input type="number" min={1} max={3650} aria-label="عدد الأيام" className="kx-input kx-days" value={custom} onChange={(e) => { setCustom(e.target.value); say(pick, e.target.value); }} /> : null}
    </span>
  );
}

function HandoverCard({ h, label, link, onClose }: { h: Handover; label: string; link: string | null; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const message = messageFor(h, label, link);
  return (
    <section ref={(el) => el?.scrollIntoView({ block: "nearest" })} className="kx-panel kx-draft kx-new" aria-live="polite">
      <div className="kx-bar">
        <h2>سلّمها للزبون: {label}</h2>
        <button type="button" className="kx-btn sm bare" onClick={onClose}>أخفِها</button>
      </div>
      <div className="in kx-stack">
        <dl className="kx-creds">
          <dt>البريد</dt><dd dir="ltr">{h.email}</dd>
          <dt>كلمة المرور</dt><dd dir={h.password ? "ltr" : undefined}>{h.password ?? "كلمته الحالية نفسها"}</dd>
        </dl>
        <p className="kx-dim">{h.note}{h.password ? " لن تظهر كلمة المرور هنا مرة أخرى." : ""}</p>
        <div className="kx-picks">
          <a className="kx-btn gold" target="_blank" rel="noreferrer" href={`https://wa.me/${h.whatsapp ?? ""}?text=${encodeURIComponent(message)}`}>
            <KxIcon name="phone" />أرسلها بواتساب
          </a>
          <button type="button" className="kx-btn" onClick={async () => { await navigator.clipboard.writeText(message); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>
            {copied ? "نُسخت" : "انسخ الرسالة"}
          </button>
        </div>
      </div>
    </section>
  );
}

/** alone: في صفحة الزبون نفسها، مفتوحة دائماً. */
function LicenseItem({ l, onHandover, alone = false }: { l: LicenseRow; onHandover: (h: Handover) => void; alone?: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [sure, setSure] = useState<"delete" | "password" | null>(null);
  const run = (fn: () => Promise<AppsResult>) =>
    start(async () => {
      const r = await fn();
      setSure(null);
      setError(r.ok ? null : r.message);
      if (r.ok && r.handover) onHandover(r.handover);
    });
  const op = (o: AppLicenseOp) => run(() => appLicenseOpAction(l.id, o));
  const trial = l.email === null;
  const [days, setDays] = useState<Term>(trial ? 7 : 35);
  const [approve, setApprove] = useState<{ email: string; password: string; days: Term } | null>(null);
  return (
    <details className="kx-item" open={alone || undefined}>
      <summary>
        <span className="kx-tag">{l.no}</span>
        <b>{l.name}</b>
        <span className="kx-tag">{l.app}</span>
        <span className={`kx-tag ${l.tone}`}>{l.status}</span>
        {l.templates ? <span className="kx-tag gold">القوالب مفتوحة</span> : null}
        <span className="end">{l.until}</span>
      </summary>
      <div className="body">
        <p>
          {l.store}، {trial ? "بدأ التجربة وحده، ولا دخول له بعد" : <span dir="ltr">{l.email}</span>}
          {l.whatsapp ? <>، <a className="kx-link" dir="ltr" target="_blank" rel="noreferrer" href={`https://wa.me/${l.whatsapp}`}>{l.whatsapp}</a></> : null}
          <br />
          {l.device ? <>الجهاز: <bdi>{l.device}</bdi>، آخر اتصال {l.seen}</> : "لا جهاز مرتبط الآن"}
          {l.templates === null ? null : <><br />{l.templates ? "قوالب المهن مفتوحة له: يختار مهنته من «الإعدادات» في التطبيق، بعد أول اتصال له بالإنترنت." : "قوالب المهن مخفية عنه."}</>}
        </p>
        {alone ? null : <p><Link className="kx-link" href={l.href}>افتح لوحة تطبيقه: ميزاته ورسالة إليه وسجله</Link></p>}
        {approve ? (
          <form className="kx-stack" onSubmit={(e) => { e.preventDefault(); run(async () => { const r = await approveTrialAction(l.id, approve); if (r.ok) setApprove(null); return r; }); }}>
            <div className="kx-access">
              <label>البريد الإلكتروني<input type="email" required dir="ltr" className="kx-input" autoComplete="off" value={approve.email} onChange={(e) => setApprove({ ...approve, email: e.target.value })} /></label>
              <label>كلمة المرور<input required minLength={8} maxLength={128} dir="ltr" className="kx-input" autoComplete="off" value={approve.password} onChange={(e) => setApprove({ ...approve, password: e.target.value })} /></label>
            </div>
            <TermPicker onChange={(d) => setApprove({ ...approve, days: d })} />
            <div className="kx-picks">
              <button className="kx-btn sm gold" disabled={pending}>افتحها له</button>
              <button type="button" className="kx-btn sm bare" onClick={() => setApprove(null)}>تراجع</button>
            </div>
          </form>
        ) : sure ? (
          <div className="kx-warn">
            <p>{sure === "delete" ? "تُحذف النسخة نهائياً، ويتوقف التطبيق عند أول اتصال له بالإنترنت. بيانات الزبون تبقى على جهازه، ويستطيع هذا الجهاز بدء تجربة جديدة. لمنعه أوقف النسخة بدل حذفها." : "يتوقف الجهاز الحالي عند أول اتصال له، وتعمل كلمة المرور الجديدة على أول جهاز يُدخلها."}</p>
            <div className="kx-picks">
              <button type="button" className="kx-btn sm gold" disabled={pending} onClick={() => (sure === "delete" ? op("delete") : run(() => newAppPasswordAction(l.id)))}>
                {sure === "delete" ? "نعم، احذفها" : "نعم، أصدرها"}
              </button>
              <button type="button" className="kx-btn sm bare" onClick={() => setSure(null)}>تراجع</button>
            </div>
          </div>
        ) : (
          <div className="kx-picks">
            {trial ? <button type="button" className="kx-btn sm gold" disabled={pending} onClick={() => setApprove({ email: "", password: suggestPassword(), days: 35 })}>افتح له النسخة</button> : null}
            <TermPicker onChange={setDays} forever={!trial} first={trial ? "7" : "35"} />
            <button type="button" className={`kx-btn sm ${trial ? "" : "gold"}`} disabled={pending} onClick={() => run(() => renewAppAction(l.id, days))}>{trial ? "مدّد التجربة" : days === null ? "اجعلها دائمة" : l.started ? "جدّد" : "غيّر المدة"}</button>
            {trial ? null : <button type="button" className="kx-btn sm" disabled={pending} onClick={() => setSure("password")}>كلمة مرور جديدة</button>}
            <button type="button" className="kx-btn sm" disabled={pending} onClick={() => op(l.suspended ? "resume" : "suspend")}>{l.suspended ? "ألغِ الإيقاف" : "أوقفها"}</button>
            {l.templates === null ? null : <button type="button" className="kx-btn sm" disabled={pending} onClick={() => op(l.templates ? "templates_off" : "templates_on")}>{l.templates ? "أخفِ القوالب عنه" : "افتح له القوالب"}</button>}
            <button type="button" className="kx-btn sm bare" disabled={pending} onClick={() => setSure("delete")}>احذفها</button>
          </div>
        )}
        {error ? <p className="kx-bad" role="alert">{error}</p> : null}
      </div>
    </details>
  );
}

/** نسخة زبون واحد في صفحته: المدة والدخول والإيقاف. */
export function LicenseDesk({ license }: { license: LicenseRow }) {
  const [handover, setHandover] = useState<Handover | null>(null);
  return (
    <>
      {handover ? <HandoverCard key={`${handover.email}${handover.password}`} h={handover} label={license.app} link={null} onClose={() => setHandover(null)} /> : null}
      <section className="kx-panel" aria-label="المدة والدخول">
        <h2>المدة والدخول</h2>
        <LicenseItem l={license} onHandover={setHandover} alone />
      </section>
    </>
  );
}

export function AccessDesk({ firstPassword, sites, links, licenses }: Props) {
  const targets = [...APPS, ...sites.map((s) => ({ id: `site:${s.id}`, name: `موقع ${s.name}` }))];
  const [target, setTarget] = useState<string>(APPS[0].id);
  const [password, setPassword] = useState(firstPassword);
  const [employee, setEmployee] = useState(false);
  const [days, setDays] = useState<Term>(35);
  const [error, setError] = useState<string | null>(null);
  const [handover, setHandover] = useState<Handover | null>(null);
  const [pending, start] = useTransition();
  const site = target.startsWith("site:");
  const noStore = site && employee;
  // نسخة لزبون واحد: اسم محله ثابت، والمدة شهر يتجدد
  const alhadi = target === "app:alhadi";
  const trades = sites.find((s) => target === `site:${s.id}`)?.trades ?? [];
  const label = (id: string) => targets.find((t) => t.id === id)?.name ?? "";

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const get = (k: string) => String(fd.get(k) ?? "");
    start(async () => {
      const r = await createAccessAction({ target, name: get("name"), storeName: alhadi ? ALHADI_NAME : get("storeName"), email: get("email"), password, whatsapp: get("whatsapp"), employee: noStore, days, trade: get("trade") });
      if (!r.ok) return setError(r.message);
      setError(null);
      setHandover(r.handover ?? null);
      form.reset();
      setPassword(suggestPassword());
    });
  }

  return (
    <>
      {handover ? <HandoverCard key={`${handover.email}${handover.password}`} h={handover} label={label(handover.target)} link={linkFor(handover.target, links, sites[0]?.id)} onClose={() => setHandover(null)} /> : null}

      <section className="kx-panel" aria-labelledby="new-access">
        <h2 id="new-access">زبون جديد</h2>
        <form onSubmit={submit} className="in kx-stack">
          <div className="kx-picks" role="radiogroup" aria-label="ماذا تفتح له؟">
            {targets.map((t) => (
              <button key={t.id} type="button" role="radio" aria-checked={t.id === target} className={`kx-btn sm ${t.id === target ? "gold" : ""}`} onClick={() => setTarget(t.id)}>{t.name}</button>
            ))}
          </div>
          <div className="kx-access">
            <label>اسم الزبون<input name="name" required maxLength={120} className="kx-input" autoComplete="off" /></label>
            {noStore || alhadi ? null : <label>اسم متجره<input name="storeName" required maxLength={120} className="kx-input" autoComplete="off" /></label>}
            <label>البريد الإلكتروني<input name="email" type="email" required dir="ltr" className="kx-input" autoComplete="off" /></label>
            <label>واتساب (اختياري)<input name="whatsapp" inputMode="tel" dir="ltr" placeholder="9639XXXXXXXX" className="kx-input" autoComplete="off" /></label>
            <div className="wide">
              <label htmlFor="access-password">كلمة المرور</label>
              <div className="kx-pass">
                <input id="access-password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} maxLength={128} dir="ltr" className="kx-input" autoComplete="off" spellCheck={false} />
                <button type="button" className="kx-btn sm" onClick={() => setPassword(suggestPassword())}>اقترح غيرها</button>
              </div>
            </div>
          </div>
          {site && !noStore && trades.length ? (
            <div className="kx-line">
              <label htmlFor="access-trade">قالب مهنته <span className="kx-dim">يُنشأ حسابه جاهزاً عليه</span></label>
              <select id="access-trade" key={target} name="trade" className="kx-input kx-trade" defaultValue="">
                <option value="">بلا قالب</option>
                {trades.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>
          ) : null}
          {site ? null : (
            <div className="kx-line"><span>مدة النسخة</span><TermPicker onChange={setDays} /></div>
          )}
          {site ? (
            <label className="kx-check"><input type="checkbox" checked={employee} onChange={(e) => setEmployee(e.target.checked)} />حساب موظف فقط، يضيفه صاحب المتجر إلى فريقه</label>
          ) : null}
          {alhadi ? <p className="kx-dim">تطبيق أندرويد خاص به وحده، بلا تجربة مجانية: يُنشأ مرة واحدة، ثم تجدده كل شهر من بطاقته في الأسفل.</p> : null}
          {error ? <p className="kx-bad" role="alert">{error}</p> : null}
          <div className="kx-picks">
            <button className="kx-btn gold" disabled={pending}>{pending ? "يُنشأ…" : noStore ? "أنشئ الحساب" : site ? "أنشئ الحساب (7 أيام مجاناً)" : "أنشئ الدخول"}</button>
          </div>
        </form>
      </section>

      <section className="kx-panel" aria-label="نسخ التطبيقات">
        <h2>نسخ التطبيقات</h2>
        {licenses.length ? licenses.map((l) => <LicenseItem key={l.id} l={l} onHandover={setHandover} />) : (
          <div className="kx-empty"><p>لا نسخ بعد. كل من يشغّل التطبيق أول مرة يظهر هنا بتجربته، وتقرر أنت متى تفتح له النسخة ولأي مدة.</p></div>
        )}
      </section>
    </>
  );
}
