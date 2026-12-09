// نتيجة Server Action موحّدة للنماذج (تُستخدم مع useActionState).
export interface FieldIssue {
  readonly key: string;
  readonly message: string;
}

export type ActionState =
  | { readonly status: "idle" }
  | { readonly status: "ok"; readonly message: string; readonly at: number }
  | { readonly status: "error"; readonly message: string; readonly issues?: readonly FieldIssue[]; readonly at: number };

export const IDLE: ActionState = { status: "idle" };
