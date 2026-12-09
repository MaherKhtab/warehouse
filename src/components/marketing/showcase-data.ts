// بيانات العروض في الصفحة العامة — كلها من المستودع التجريبي الحقيقي أو من منطق النظام نفسه.
import { demoShowcaseCatalog } from "@/core/services/demo-seed";
import { interpretVoice } from "@/lib/voice/interpret";

/** الجملة المعروضة في عرض الإدخال الصوتي (يختبرها test/voice.test.ts على الكتالوج التجريبي). */
export const SHOWCASE_SENTENCE = "استلام خمسة وعشرين شريط تغليف في منطقة الاستلام";

export function showcaseData() {
  const catalog = demoShowcaseCatalog();
  const voice = interpretVoice(SHOWCASE_SENTENCE, catalog);
  const box = catalog.variants.find((v) => v.sku === "BOX-6040");
  const glue = catalog.variants.find((v) => v.sku === "GLUE-5L");
  if (!box || !glue) throw new Error("showcase: demo catalog changed");
  return {
    voice: {
      sentence: SHOWCASE_SENTENCE,
      kind: voice.kind,
      item: voice.variant ? `${voice.variant.sku} — ${voice.variant.label}` : null,
      quantity: voice.quantity ?? null,
      location: catalog.locations.find((l) => l.id === voice.locationId)?.path ?? null,
    },
    scan: { sku: box.sku, label: box.label, barcode: box.barcode, price: box.price },
    /** رصيد اللاصق في المستودع التجريبي بعد حركاته (11 = 18 مستلمة − 7 مصروفة) مقابل حده 12. */
    lowStock: { sku: glue.sku, label: glue.label, onHand: 11, reorderPoint: Number(glue.reorderPoint) },
  };
}
