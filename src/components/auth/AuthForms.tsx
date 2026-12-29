"use client";
// نماذج تسجيل الدخول وحساب مالك المنصة الأول. كلمات المرور لا تُعاد للعميل في حالة النموذج.
// method="post": إن أُرسل النموذج قبل جهوز الصفحة فلا تظهر كلمة المرور في العنوان ولا في سجلات الخادم.
import Link from "next/link";
import { signInAction, signUpAction } from "@/server/actions/auth";
import { Field, FormStatus, SubmitButton, inputClass } from "@/components/ui/form";
import { useFormAction } from "@/components/ui/use-form-action";

export function SignInForm({ next, desktop = false }: { next?: string; desktop?: boolean }) {
  const { state, pending, onSubmit } = useFormAction(signInAction);
  return (
    <form method="post" onSubmit={onSubmit} className="space-y-4">
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <Field label="البريد الإلكتروني">
        <input name="email" type="email" required autoComplete="email" className={`${inputClass} ltr-value`} />
      </Field>
      <Field label="كلمة المرور">
        <input name="password" type="password" required autoComplete="current-password" className={`${inputClass} ltr-value`} />
      </Field>
      <FormStatus state={state} pending={pending} />
      <SubmitButton pending={pending} pendingLabel="جارٍ الدخول...">
        دخول
      </SubmitButton>
      <p className="text-sm text-ink-600">
        {desktop ? "وصلتك كلمة مرور جديدة من كايروس؟ " : "ليس لديك حساب؟ "}
        <Link href={desktop ? "/activate" : "/signup"} className="font-medium text-ink-900 underline">
          {desktop ? "فعّلها هنا" : "اطلب تجربتك المجانية"}
        </Link>
      </p>
    </form>
  );
}

/** حساب مالك المنصة على موقع جديد (مرة واحدة). */
export function OwnerSetupForm() {
  const { state, pending, onSubmit } = useFormAction(signUpAction);
  return (
    <form method="post" onSubmit={onSubmit} className="space-y-4">
      <p className="text-sm leading-relaxed text-ink-600">أول تشغيل لهذا الموقع: أنشئ حساب مدير المنصة ببريد من قائمة PLATFORM_ADMIN_EMAILS. يختفي هذا النموذج بعدها.</p>
      <Field label="الاسم">
        <input name="name" required autoComplete="name" className={inputClass} />
      </Field>
      <Field label="البريد الإلكتروني">
        <input name="email" type="email" required autoComplete="email" className={`${inputClass} ltr-value`} />
      </Field>
      <Field label="كلمة المرور" hint="8 أحرف على الأقل">
        <input
          name="password"
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
          className={`${inputClass} ltr-value`}
        />
      </Field>
      <Field label="تأكيد كلمة المرور">
        <input
          name="confirmPassword"
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
          className={`${inputClass} ltr-value`}
        />
      </Field>
      <FormStatus state={state} pending={pending} />
      <SubmitButton pending={pending} pendingLabel="جارٍ الإنشاء...">
        أنشئ حساب مدير المنصة
      </SubmitButton>
    </form>
  );
}
