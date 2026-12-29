"use client";
// إدارة الأعضاء (للمالك): إضافة بالبريد، تغيير الدور، الإزالة.
import { TERMS } from "@/core/edition";
import { MEMBER_ROLES, ROLE_LABELS, type MemberRole } from "@/core/roles";
import { addMemberAction, removeMemberAction, updateMemberRoleAction } from "@/server/actions/members";
import { Field, FormStatus, SubmitButton, inputClass } from "@/components/ui/form";
import { useFormAction } from "@/components/ui/use-form-action";
import { btn } from "@/components/ui/styles";

function RoleOptions() {
  return (
    <>
      {MEMBER_ROLES.map((r) => (
        <option key={r} value={r}>
          {ROLE_LABELS[r]}
        </option>
      ))}
    </>
  );
}

export function AddMemberForm() {
  const { state, pending, onSubmit } = useFormAction(addMemberAction);
  return (
    <form onSubmit={onSubmit} className="space-y-4" key={state.status === "ok" ? state.at : "form"}>
      <Field label="بريد المستخدم" hint="حساب الموظف تفتحه لك كايروس، ثم تضيفه هنا ببريده">
        <input name="email" type="email" required className={`${inputClass} ltr-value`} />
      </Field>
      <Field label="الدور">
        <select name="role" defaultValue="staff" className={inputClass}>
          <RoleOptions />
        </select>
      </Field>
      <FormStatus state={state} pending={pending} />
      <SubmitButton pending={pending}>إضافة العضو</SubmitButton>
    </form>
  );
}

export function MemberRowActions({ userId, role, label }: { userId: string; role: MemberRole; label: string }) {
  const update = useFormAction(updateMemberRoleAction);
  const remove = useFormAction(removeMemberAction);
  const error = [update.state, remove.state].find((s) => s.status === "error");
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <form onSubmit={update.onSubmit} className="flex items-center gap-2">
        <input type="hidden" name="userId" value={userId} />
        <select name="role" defaultValue={role} aria-label={`دور ${label}`} className={`${inputClass.replace("w-full", "w-auto")} py-1`}>
          <RoleOptions />
        </select>
        <button disabled={update.pending} className={btn("secondary", "xs")}>
          حفظ
        </button>
      </form>
      <form
        onSubmit={(e) => {
          if (!window.confirm(`إزالة ${label} من ${TERMS.thePlace}؟`)) return e.preventDefault();
          remove.onSubmit(e);
        }}
      >
        <input type="hidden" name="userId" value={userId} />
        <button disabled={remove.pending} className={btn("danger", "xs")}>
          إزالة
        </button>
      </form>
      {error ? <FormStatus state={error} /> : null}
    </div>
  );
}
