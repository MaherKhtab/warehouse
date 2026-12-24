// الصفحة العامة لـ«منزلي»: المخطط المفكَّك لمتجر الأدوات المنزلية التجريبي نفسه (كل رقم من كتالوجه).
import { homewareShowcase } from "@/core/services/demo-seed-homeware";
import { logHeight } from "@/core/schematic/iso";
import type { SchematicLayer } from "@/components/schematic/Exploded";
import { LandingFrame } from "./LandingFrame";

function layers(): SchematicLayer[] {
  const items = homewareShowcase();
  const prices = items.map((i) => Number(i.price));
  const top = Math.max(...prices, 1);
  const byCategory = new Map<string, number>();
  for (const i of items) byCategory.set(i.category, (byCategory.get(i.category) ?? 0) + 1);
  const cats = [...byCategory.entries()].slice(0, 6);
  const maxCat = Math.max(...cats.map(([, n]) => n), 1);
  const appliances = items.filter((i) => i.serial);
  return [
    {
      id: "show",
      title: "صالة العرض",
      figure: String(items.length),
      note: "قطعة وطقماً في المتجر التجريبي، بألوانها وسعاتها. ارتفاع الصندوق = سعرها.",
      shapes: items.slice(0, 12).map((i) => ({ kind: "box", h: logHeight(Number(i.price), top, 52), accent: i.shape === "set" })),
    },
    {
      id: "cats",
      title: "الأقسام",
      figure: String(byCategory.size),
      note: "أقسام المتجر؛ ارتفاع كل صندوق = عدد أصنافه.",
      shapes: cats.map(([name, n]) => ({ kind: "box", h: logHeight(n, maxCat, 52), tag: name.split(" ")[0] })),
    },
    {
      id: "ledger",
      title: "الأجهزة بالكفالة",
      figure: String(appliances.length),
      note: "أجهزة تُتبَّع برقمها التسلسلي: متى بيعت ولمن، وكفالتها.",
      shapes: appliances.slice(0, 5).map((a) => ({ kind: "line", weight: (a.warrantyMonths ?? 6) / 24, accent: true })),
    },
  ];
}

export function HomewareLanding() {
  return (
    <LandingFrame
      c={{
        kicker: "نظام متاجر الأدوات المنزلية والكهربائيات الصغيرة",
        title: "آلاف الأصناف الصغيرة،",
        accent: "تحت السيطرة.",
        lead: "الألوان والسعات، الأطقم، أرقام الأجهزة وكفالاتها، وحجوزات الزبائن — بالمسح أو بالصوت، وحتى دون إنترنت.",
        stamp: "متجر تجريبي حقيقي، يُنشأ لك عند التسجيل",
        caption: "مخطط متجر الأدوات المنزلية التجريبي مفكَّكاً: صالة العرض ثم الأقسام ثم الأجهزة",
        layers: layers(),
        specsTitle: "مصمم لمتاجر البيت",
        specs: [
          { title: "أطقم تُجمَّع وتُفكَّك", text: "طقم سفرة من صحونه وأكوابه بخطوة، ويُفك إن أراد الزبون قطعاً منفردة." },
          { title: "أجهزة برقمها وكفالتها", text: "كل غلاية وخلاط برقم تسلسلي: متى بيع ولمن، ومدة كفالته." },
          { title: "ألوان وسعات بباركود", text: "طنجرة 24 و28، أسود وبيج — كل نسخة برمزها وحد طلبها." },
          { title: "حجوزات الزبائن", text: "احجز الطقم لمن دفع العربون، فلا يُباع لغيره." },
          { title: "بين الفروع والمخزن", text: "من مخزن الكراتين لصالة العرض أو لفرع، مع «في الطريق»." },
          { title: "جرد وأعمار المخزون", text: "جرد رف دون إغلاق المتجر، ومعرفة القطع الراكدة." },
          { title: "ملصقات وباركود", text: "ملصقات أسعار على طابعة حرارية أو ورق A4، والبيع بالمسح." },
          { title: "بالصوت ودون إنترنت", text: "سجّل البيع بصوتك أو بالمسح، ويتزامن وحده عند عودة الاتصال." },
        ],
        steps: [
          { title: "أنشئ متجرك", text: "اسم وحساب فقط." },
          { title: "رتّب أصنافك", text: "صالة العرض والمخزن والفروع، أو ابدأ ببيانات تجريبية." },
          { title: "بِع واستلم بالمسح", text: "والنقص ينبّهك قبل أن ينفد." },
        ],
        facts: [
          { value: "0", label: "تعديل يدوي للأرصدة — كل تغيير حركة مسجلة" },
          { value: "35", label: "يوماً يعمل فيها كل جهاز دون اتصال بترخيصه" },
          { value: "3", label: "أدوار: مالك، مدير، موظف — بصلاحيات مفروضة" },
          { value: "4", label: "أنواع باركود: EAN-13 وCode 128 وQR وGS1-128" },
        ],
        closing: "جاهز ترتّب متجرك؟",
      }}
    />
  );
}
