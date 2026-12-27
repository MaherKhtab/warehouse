"use client";
// إنشاء مستودع: الاسم والمعرّف فقط (الإصدار يحدد القطاع)، مع خيار تعبئته ببيانات تجريبية.
import { EDITION, TERMS } from "@/core/edition";
import { createStoreAction } from "@/server/actions/stores";
import { Field, FormStatus, SubmitButton, inputClass } from "@/components/ui/form";
import { useFormAction } from "@/components/ui/use-form-action";
import { Icon } from "@/components/shell/icons";

export function StoreForm() {
  const { state, pending, onSubmit } = useFormAction(createStoreAction);
  return (
    <form onSubmit={onSubmit} className="space-y-4" key={state.status === "ok" ? state.at : "form"}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={`اسم ${TERMS.thePlace}`}>
          <input name="name" required className={inputClass} placeholder={TERMS.namePlaceholder} />
        </Field>
        <Field label="المعرّف (بالإنجليزية)" hint="أحرف صغيرة وأرقام وشرطة">
          <input name="slug" required pattern="[a-z0-9][a-z0-9\-]{1,62}" className={`${inputClass} ltr-value`} placeholder="al-noor" />
        </Field>
      </div>
      <label className="flex cursor-pointer items-start gap-3 rounded-2xl px-4 py-3.5 text-sm ring-1 ring-ink-900/10 transition-[background-color,box-shadow] duration-200 has-[:checked]:bg-brand-400/10 has-[:checked]:ring-2 has-[:checked]:ring-brand-400">
        <input type="checkbox" name="demo" defaultChecked className="mt-1 accent-brand-500" />
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-night text-brand-300">
          <Icon name="box" className="size-[1.1rem]" />
        </span>
        <span className="space-y-0.5">
          <span className="flex items-center gap-2 font-medium text-ink-900">
            تعبئة ببيانات تجريبية <span className="rounded-full bg-brand-400 px-2 py-0.5 text-[10px] font-semibold text-night">موصى به</span>
          </span>
          <span className="block text-xs leading-relaxed text-ink-500">
            {EDITION.id === "accounting"
              ? "محل وفرع بأصناف وأسعار وباركودات، ومشتريات ومبيعات حقيقية مقيّدة في الدفاتر — لترى الأرباح والصندوق والتقارير من أول نقرة."
              : EDITION.id === "homeware"
              ? "صالة عرض بأقسامها ومخزن كراتين وفرع، طناجر وصحون بألوانها، طقم سفرة يُجمَّع ويُفكَّك، غلايات وخلاطات برقم تسلسلي وكفالة، وحجوزات زبائن وبضاعة في الطريق. تبدأ التجربة من أول نقرة."
              : "مستودع رئيسي وفرع بممراته ورفوفه، أصناف بباركوداتها وحدود إعادة الطلب، وحركات حقيقية في الدفتر — ومثال حي لكل ميزة: موجات وتغليف وشحن وأرصفة وفوترة. تبدأ التجربة من أول نقرة."}
          </span>
        </span>
      </label>
      <FormStatus state={state} pending={pending} />
      <SubmitButton pending={pending} pendingLabel={`نجهّز ${TERMS.yourPlace}…`}>
        إنشاء {TERMS.thePlace}
      </SubmitButton>
    </form>
  );
}
