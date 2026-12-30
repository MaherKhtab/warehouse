"use client";
// مستودع فارغ: زر واحد يملؤه ببيانات تجريبية متكاملة (معاملة واحدة على الخادم تحت RLS).
import { EDITION, PLAIN, TERMS } from "@/core/edition";
import { seedDemoAction } from "@/server/actions/stores";
import { FormStatus, SubmitButton } from "@/components/ui/form";
import { useFormAction } from "@/components/ui/use-form-action";

/** trade: اسم قالب مهنته، فتكون البضاعة من مهنته. */
export function SeedDemo({ trade }: { trade: string | null }) {
  const { state, pending, onSubmit } = useFormAction(seedDemoAction);
  return (
    <section className="relative overflow-hidden rounded-3xl bg-night p-6 text-white shadow-lift sm:p-8">
      <form onSubmit={onSubmit} className="relative max-w-xl space-y-4">
        <h2 className="text-xl font-bold">{trade ? `شاهد ${TERMS.yourPlace} ممتلئاً ببضاعة مهنتك` : `${TERMS.yourPlace} فارغ — جرّبه ببيانات جاهزة`}</h2>
        <p className="text-sm leading-relaxed text-ink-600">
          {trade
            ? `نضيف أصنافاً من «${trade}» بكل خاناتها وكمياتها وباركوداتها، وحركاتها في الأسابيع الماضية، وما ينقصك منها. للتجربة: لا تستعملها في ${TERMS.thePlace} الذي ستعمل عليه فعلاً.`
            : PLAIN
            ? "نملأ المتجر بأصناف وزبائن وفواتير تجريبية لترى البرنامج وهو يعمل. لا تستعملها في المتجر الذي ستبيع منه فعلاً."
            : EDITION.id === "homeware"
            ? "نُنشئ لك صالة عرض برف للطناجر وآخر للصحون وقسم للأجهزة وركن للديكور، ومخزن كراتين وفرعاً، وأصنافاً بألوانها وسعاتها وباركوداتها، وطقم سفرة، وأجهزة برقم تسلسلي وكفالة، وحركات بيع واستلام وجرد — فترى الأرصدة والدفتر المتوازن فوراً."
            : "نُنشئ لك مستودعاً رئيسياً بمنطقة استلام وممر برفّين، و11 صنفاً مستودعياً بخمس عشرة نسخة وباركوداتها، وحركات استلام وترتيب وصرف وجرد — فترى الأرصدة والدفتر المتوازن ورصيف الحركة فوراً."}
        </p>
        <FormStatus state={state} pending={pending} />
        <SubmitButton pending={pending} pendingLabel="جارٍ التجهيز...">
          {trade ? "املأه ببضاعة مهنتي" : `املأ ${TERMS.thePlace} ببيانات تجريبية`}
        </SubmitButton>
      </form>
    </section>
  );
}
