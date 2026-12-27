"use client";
// نماذج تسجيل الدخول وإنشاء الحساب. كلمات المرور لا تُعاد للعميل في حالة النموذج.
import Link from "next/link";
import { signInAction, signUpAction } from "@/server/actions/auth";
import { Field, FormStatus, SubmitButton, inputClass } from "@/components/ui/form";
import { useFormAction } from "@/components/ui/use-form-action";

export function SignInForm({ next }: { next?: string }) {
  const { state, pending, onSubmit } = useFormAction(signInAction);
  return (
    <form onSubmit={onSubmit} className="space-y-4">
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
        ليس لديك حساب؟{" "}
        <Link href="/signup" className="font-medium text-ink-900 underline">
          أنشئ حساباً
        </Link>
      </p>
    </form>
  );
}

export function SignUpForm() {
  const { state, pending, onSubmit } = useFormAction(signUpAction);
  return (
    <form onSubmit={onSubmit} className="space-y-4">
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
        إنشاء الحساب
      </SubmitButton>
      <p className="text-sm text-ink-600">
        لديك حساب؟{" "}
        <Link href="/login" className="font-medium text-ink-900 underline">
          سجّل الدخول
        </Link>
      </p>
    </form>
  );
}
