"use client";
// method="post": إن أُرسل النموذج قبل جهوز الصفحة فلا تظهر كلمة المرور في العنوان ولا في سجلات الخادم.
import { useRef, useState } from "react";
import { Field, FormStatus, SubmitButton, inputClass } from "@/components/ui/form";
import { btn } from "@/components/ui/styles";
import { useFormAction } from "@/components/ui/use-form-action";
import { activateAction, checkLicenseAction, lanAction, resumeTrialAction, startTrialAction } from "@/server/actions/desktop";

const WAIT = "نتصل بكايروس، قد يأخذ دقيقة…";

export function TrialForm() {
  const { state, pending, onSubmit } = useFormAction(startTrialAction);
  return (
    <form method="post" onSubmit={onSubmit} className="space-y-4">
      <p className="leading-relaxed text-ink-600">جرّب كل شيء ثلاثة أيام مجاناً. ما تسجله في التجربة يبقى معك حين تشترك.</p>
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
