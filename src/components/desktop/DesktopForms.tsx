"use client";
// method="post": إن أُرسل النموذج قبل جهوز الصفحة فلا تظهر كلمة المرور في العنوان ولا في سجلات الخادم.
import { useRef, useState, type FormEvent } from "react";
import { Field, FormStatus, SubmitButton, inputClass } from "@/components/ui/form";
import { btn } from "@/components/ui/styles";
import { useFormAction } from "@/components/ui/use-form-action";
import { activateAction, checkLicenseAction, lanAction, resumeTrialAction, startTrialAction } from "@/server/actions/desktop";

const WAIT = "نتصل بكايروس، قد يأخذ دقيقة…";

export function TrialForm() {
  const { state, pending, onSubmit } = useFormAction(startTrialAction);
  return (
    <form method="post" onSubmit={onSubmit} className="space-y-4">
      <p className="leading-relaxed text-ink-600">جرّب كل شيء سبعة أيام مجاناً. ما تسجله في التجربة يبقى معك حين تشترك.</p>
      <Field label="اسمك"><input name="name" required maxLength={120} autoComplete="name" className={inputClass} /></Field>
      <Field label="اسم محلك"><input name="store" required maxLength={120} className={inputClass} /></Field>
      <Field label="رقم واتساب" hint="لنتواصل معك حين تريد الاشتراك">
        <input name="whatsapp" type="tel" required className={`${inputClass} ltr-value`} />
      </Field>
      <FormStatus state={state} />
      <SubmitButton pending={pending} pendingLabel={WAIT}>ابدأ التجربة المجانية</SubmitButton>
    </form>
  );
}

export function ResumeTrial() {
  const { state, pending, onSubmit } = useFormAction(resumeTrialAction);
  return (
    <form onSubmit={onSubmit} className="space-y-3 border-b border-ink-900/10 pb-6">
      <SubmitButton pending={pending}>تابع تجربتك</SubmitButton>
      <FormStatus state={state} />
    </form>
  );
}

export function ActivateForm() {
  const { state, pending, onSubmit } = useFormAction(activateAction);
  return (
    <form method="post" onSubmit={onSubmit} className="space-y-4 text-start">
      <Field label="البريد الإلكتروني">
        <input name="email" type="email" required autoComplete="email" className={`${inputClass} ltr-value`} />
      </Field>
      <Field label="كلمة المرور" hint="كما وصلتك من كايروس تماماً، مع الشرطات">
        <input name="password" required autoComplete="off" spellCheck={false} className={`${inputClass} ltr-value`} />
      </Field>
      <FormStatus state={state} />
      <SubmitButton pending={pending} pendingLabel={WAIT}>افتح النسخة</SubmitButton>
    </form>
  );
}

export function CheckLicense() {
  const { state, pending, onSubmit } = useFormAction(checkLicenseAction);
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <SubmitButton pending={pending} pendingLabel={WAIT}>تحقق الآن</SubmitButton>
      <FormStatus state={state} />
    </form>
  );
}

export function LanSwitch({ on }: { on: boolean }) {
  const { state, pending, onSubmit } = useFormAction(lanAction);
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <input type="hidden" name="on" value={on ? "0" : "1"} />
      <button disabled={pending} className={btn(on ? "secondary" : "primary")}>{on ? "أغلق دخول الهواتف" : "اسمح بدخول الهواتف"}</button>
      <FormStatus state={state} />
    </form>
  );
}

/** «مركز الهادي»: النسخة ملف مشفّر بكلمة مرور يختارها صاحبه، يحفظه أينما شاء. */
export function SealedBackup() {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const say = async (res: Response, otherwise: string) => setStatus({ ok: false, text: ((await res.json().catch(() => null)) as { message?: string } | null)?.message ?? otherwise });
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const password = String(fd.get("password"));
    if (password !== String(fd.get("again"))) return setStatus({ ok: false, text: "كلمتا المرور غير متطابقتين" });
    setBusy(true);
    try {
      const res = await fetch("/api/desktop/backup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password }) });
      if (res.ok) {
        const { url } = (await res.json()) as { url: string };
        form.reset();
        setStatus({ ok: true, text: "اختر مكان حفظ الملف، ولا تغلق التطبيق حتى تظهر رسالة «حُفظ الملف». واكتب كلمة المرور في مكان آمن." });
        window.location.href = url;
      } else await say(res, "تعذر الحفظ");
    } catch {
      setStatus({ ok: false, text: "تعذر الحفظ" });
    }
    setBusy(false);
  }
  async function restore(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const password = String(new FormData(e.currentTarget).get("password"));
    setBusy(true);
    setStatus({ ok: true, text: "تُستعاد النسخة ويُعاد فتح التطبيق…" });
    try {
      const bytes = new TextEncoder().encode(password);
      const res = await fetch("/api/desktop/restore", { method: "POST", headers: { "x-backup-password": btoa(String.fromCharCode(...bytes)) }, body: file });
      if (res.ok) return; // التطبيق يعيد تشغيل نفسه
      await say(res, "تعذرت الاستعادة");
    } catch {
      setStatus({ ok: false, text: "تعذرت الاستعادة" });
    }
    setBusy(false);
  }
  const secret = (name: string) => <input name={name} type="password" required minLength={6} maxLength={200} autoComplete="new-password" className={`${inputClass} ltr-value`} />;
  return (
    <div className="space-y-5">
      <form method="post" onSubmit={save} className="space-y-3">
        <Field label="كلمة مرور للنسخة" hint="6 أحرف على الأقل">{secret("password")}</Field>
        <Field label="أعد كتابتها">{secret("again")}</Field>
        <p className="text-xs leading-relaxed text-amber-800">بلا هذه الكلمة لا يفتح الملف أحد، ولا كايروس. إن نسيتها ضاعت النسخة.</p>
        <button disabled={busy} className={btn("primary")}>احفظ نسخة مشفّرة</button>
      </form>
      <div className="border-t border-ink-900/10 pt-4">
        <button type="button" disabled={busy} className={btn("secondary")} onClick={() => input.current?.click()}>استعد من ملف</button>
        <input ref={input} type="file" accept=".hadi" hidden onChange={(e) => { setFile(e.target.files?.[0] ?? null); setStatus(null); e.target.value = ""; }} />
      </div>
      {file ? (
        <form method="post" onSubmit={restore} className="space-y-3 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-300/60">
          <p>تحل بيانات الملف <bdi>{file.name}</bdi> محل البيانات الظاهرة الآن. بياناتك الحالية تُنقل جانباً على هذا الجهاز ولا تُحذف.</p>
          <Field label="كلمة مرور هذه النسخة">{secret("password")}</Field>
          <div className="flex gap-3">
            <button disabled={busy} className={btn("primary", "sm")}>نعم، استعدها</button>
            <button type="button" disabled={busy} className={btn("secondary", "sm")} onClick={() => setFile(null)}>تراجع</button>
          </div>
        </form>
      ) : null}
      {status ? <p role={status.ok ? "status" : "alert"} className={`text-sm ${status.ok ? "text-ink-700" : "text-rose-700"}`}>{status.text}</p> : null}
    </div>
  );
}

/** حفظ كل البيانات في ملف، واستعادتها منه. الاستعادة تستبدل الحالي، فتحتاج تأكيداً. */
export function BackupTools() {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function restore() {
    setBusy(true);
    setStatus("تُستعاد النسخة ويُعاد فتح التطبيق…");
    try {
      const res = await fetch("/api/desktop/restore", { method: "POST", body: file });
      if (res.ok) return; // التطبيق يعيد تشغيل نفسه
      setStatus(((await res.json().catch(() => null)) as { message?: string } | null)?.message ?? "تعذرت الاستعادة");
    } catch {
      setStatus("تعذرت الاستعادة");
    }
    setBusy(false);
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        <a href="/api/desktop/backup" className={btn("primary")}>احفظ نسخة الآن</a>
        <button type="button" disabled={busy} className={btn("secondary")} onClick={() => input.current?.click()}>استعد من ملف</button>
        <input ref={input} type="file" accept=".kairos" hidden onChange={(e) => { setFile(e.target.files?.[0] ?? null); setStatus(null); e.target.value = ""; }} />
      </div>
      {file && !busy ? (
        <div className="space-y-3 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-300/60">
          <p>تحل بيانات الملف <bdi>{file.name}</bdi> محل البيانات الظاهرة الآن. بياناتك الحالية تُنقل جانباً على هذا الجهاز ولا تُحذف.</p>
          <div className="flex gap-3">
            <button type="button" className={btn("primary", "sm")} onClick={() => void restore()}>نعم، استعدها</button>
            <button type="button" className={btn("secondary", "sm")} onClick={() => setFile(null)}>تراجع</button>
          </div>
        </div>
      ) : null}
      {status ? <p role="status" className="text-sm text-ink-700">{status}</p> : null}
    </div>
  );
}
