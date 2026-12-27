// صفحة عامة تُرسل للزبون: يختار مهنته فيرى نموذجه الحقيقي ويجرّبه، ثم يطلبه. الرابط المباشر: ‎/templates#clothing
import type { Metadata } from "next";
import { GALLERY } from "@/core/template-gallery";
import { TemplateGallery } from "@/components/gallery/TemplateGallery";

export const metadata: Metadata = {
  title: "نظام جاهز لمهنتك",
  description: `${GALLERY.length} قوالب جاهزة: ألبسة، غذائيات، قطع سيارات، موبايلات، أدوات منزلية وغيرها. اختر مهنتك وجرّب نموذجك قبل أن تشترك.`,
};

export default function TemplatesPage() {
  const phone = (process.env.SUPPORT_WHATSAPP ?? "").replace(/\D/g, "");
  return (
    <div className="space-y-8">
      <header className="space-y-3">
        <h1 className="text-[2rem] font-bold leading-[1.25] text-balance text-ink-900 sm:text-[2.6rem]">اختر مهنتك، ونظامك جاهز لها</h1>
        <p className="max-w-[60ch] leading-relaxed text-ink-600">
          لكل مهنة خاناتها. اختر الأقرب إليك وجرّب النموذج كما ستستعمله في محلك. وإن احتجت خانة أخرى أو اسماً مختلفاً، نعدّله لك وحدك.
        </p>
      </header>
      <TemplateGallery phone={phone || null} />
    </div>
  );
}
