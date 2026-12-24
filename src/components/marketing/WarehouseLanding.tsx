// الصفحة العامة لـ«المستودع»: المخطط المفكَّك للمستودع التجريبي الحقيقي (DEMO_DOCK) الذي يحصل عليه الزائر.
import { DEMO_DOCK } from "@/core/dashboard/demo-dock";
import { logHeight } from "@/core/schematic/iso";
import type { SchematicLayer } from "@/components/schematic/Exploded";
import { LandingFrame } from "./LandingFrame";

function layers(): SchematicLayer[] {
  const d = DEMO_DOCK;
  const maxItems = Math.max(...d.racks.map((r) => r.items), 1);
  const lane = (k: string) => d.lanes.find((l) => l.kind === k);
  const flows = [
    { tag: "وارد", n: lane("supplier")?.inbound ?? 0 },
    { tag: "صادر", n: lane("customer")?.outbound ?? 0 },
    { tag: "نقل", n: d.internalTransfers },
    { tag: "تسوية", n: (lane("adjustment")?.inbound ?? 0) + (lane("adjustment")?.outbound ?? 0) },
  ];
  const maxFlow = Math.max(...flows.map((f) => f.n), 1);
  return [
    {
      id: "goods",
      title: "البضاعة في مواقعها",
      figure: String(d.itemsOnHand),
      note: `صنفاً برصيد في ${d.racksTotal} موقعاً. ارتفاع الصندوق = عدد الأصناف في الموقع.`,
      shapes: d.racks.map((r) => ({ kind: "box", h: logHeight(r.items, maxItems, 56), tag: r.code, accent: r.items === maxItems })),
    },
    {
      id: "flow",
      title: "الحركة",
      figure: String(d.totalMovements),
      note: `حركة خلال ${d.days} يوماً: وارد وصادر ونقل وتسوية.`,
      shapes: flows.map((f) => ({ kind: "box", h: logHeight(f.n, maxFlow, 56), tag: f.tag })),
    },
    {
      id: "ledger",
      title: "الدفتر",
      figure: String(d.discrepancies),
      note: "فرق بين الأرصدة والدفتر: كل حركة قيد بطرفين.",
      shapes: flows.map((f) => ({ kind: "line", weight: f.n / maxFlow, accent: true })),
    },
  ];
}

export function WarehouseLanding() {
  return (
    <LandingFrame
      c={{
        kicker: "نظام المستودعات والمخزون",
        title: "كل قطعة في مستودعك،",
        accent: "في مكانها الصحيح.",
        lead: "استلم وسكّن واصرف واجرد بالمسح أو بالصوت، حتى دون إنترنت — بدفتر قيد مزدوج لا يسمح لرصيد أن يتغير بلا حركة.",
        stamp: "مستودع تجريبي حقيقي، يُنشأ لك عند التسجيل",
        caption: "مخطط المستودع التجريبي مفكَّكاً: البضاعة ثم الحركة ثم الدفتر",
        layers: layers(),
        specsTitle: "ما يفعله لك كل يوم",
        specs: [
          { title: "استلام وتسكين", text: "أوامر وارد بالكميات المتوقعة، واقتراح الموقع المناسب لكل صنف." },
          { title: "تجهيز وتغليف وشحن", text: "قوائم التقاط مرتبة، وتغليف بالمسح، وبوليصة وشحنة لكل طلب." },
          { title: "جرد بلا إغلاق", text: "جرد موقع واحد والمستودع يعمل، والفرق قيد موثّق لا تعديل يدوي." },
          { title: "مواقع حتى الخانة", text: "مستودعات وممرات ورفوف وخانات وطبليات، وكل منها بباركود." },
          { title: "تتبّع دقيق", text: "تشغيلة وصلاحية أو رقم تسلسلي، من المورد إلى الزبون." },
          { title: "بالصوت ودون إنترنت", text: "قل «استلام عشرين كرتون» أو امسح؛ يُحفظ على الجهاز ثم يتزامن دون تكرار." },
          { title: "تنبيه قبل النفاد", text: "حد إعادة طلب لكل صنف، وكمية مقترحة للشراء." },
          { title: "فريق بصلاحيات", text: "مالك ومدير وموظف، مفروضة في قاعدة البيانات لا في الواجهة فقط." },
        ],
        steps: [
          { title: "أنشئ مستودعك", text: "اسم وحساب فقط." },
          { title: "عبّئه أو أدخل أصنافك", text: "بيانات تجريبية بنقرة، أو أضف مواقعك وأصنافك." },
          { title: "امسح وسجّل", text: "كل حركة تظهر فوراً على مخططك." },
        ],
        facts: [
          { value: "0", label: "تعديل يدوي للأرصدة — كل تغيير حركة مسجلة" },
          { value: "4", label: "أنواع باركود: EAN-13 وCode 128 وQR وGS1-128" },
          { value: "3", label: "أدوار بصلاحيات مفروضة في قاعدة البيانات" },
          { value: "5", label: "أنواع حركات تُسجَّل دون اتصال وتتزامن لاحقاً" },
        ],
        closing: "جاهز ترتّب مستودعك؟",
      }}
    />
  );
}
