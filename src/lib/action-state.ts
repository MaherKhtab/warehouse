// نتيجة Server Action موحّدة للنماذج (تُستخدم مع useActionState).
export interface FieldIssue {
  readonly key: string;
  readonly message: string;
}

export type ActionState =
  | { readonly status: "idle" }
  | { readonly status: "ok"; readonly message: string; readonly at: number }
  | { readonly status: "error"; readonly message: string; readonly issues?: readonly FieldIssue[]; readonly at: number }
  /** يحتاج تأكيداً بعد عرض الأثر: إعادة الإرسال مع confirmToken نفسه تُطبّق التغيير. */
  | { readonly status: "confirm"; readonly message: string; readonly warnings: readonly string[]; readonly token: string; readonly at: number };

export const IDLE: ActionState = { status: "idle" };
