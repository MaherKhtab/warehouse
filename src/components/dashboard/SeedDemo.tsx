"use client";
// مستودع فارغ: زر واحد يملؤه ببيانات تجريبية متكاملة (معاملة واحدة على الخادم تحت RLS).
import { EDITION, TERMS } from "@/core/edition";
import { seedDemoAction } from "@/server/actions/stores";
import { FormStatus, SubmitButton } from "@/components/ui/form";
import { useFormAction } from "@/components/ui/use-form-action";

export function SeedDemo() {
  const { state, pending, onSubmit } = useFormAction(seedDemoAction);
  return (
    <section className="relative overflow-hidden rounded-3xl bg-ink-950 p-6 text-white shadow-lift sm:p-8">
      <div aria-hidden="true" className="pointer-events-none absolute -top-16 end-[-4rem] size-64 rounded-full bg-brand-400/20 blur-3xl" />
      <form onSubmit={onSubmit} className="relative max-w-xl space-y-4">
        <h2 className="text-xl font-bold">{TERMS.yourPlace} فارغ — جرّبه ببيانات جاهزة</h2>
        <p className="text-sm leading-relaxed text-ink-300">
          {EDITION.id === "homeware"
            ? "نُنشئ لك صالة عرض برف للطناجر وآخر للصحون وقسم للأجهزة وركن للديكور، ومخزن كراتين وفرعاً، وأصنافاً بألوانها وسعاتها وباركوداتها، وطقم سفرة، وأجهزة برقم تسلسلي وكفالة، وحركات بيع واستلام وجرد — فترى الأرصدة والدفتر المتوازن فوراً."
            : "نُنشئ لك مستودعاً رئيسياً بمنطقة استلام وممر برفّين، و11 صنفاً مستودعياً بخمس عشرة نسخة وباركوداتها، وحركات استلام وترتيب وصرف وجرد — فترى الأرصدة والدفتر المتوازن ورصيف الحركة فوراً."}
        </p>
        <FormStatus state={state} />
        <SubmitButton pending={pending} pendingLabel="جارٍ التجهيز...">
          املأ {TERMS.thePlace} ببيانات تجريبية
        </SubmitButton>
      </form>
    </section>
  );
}
