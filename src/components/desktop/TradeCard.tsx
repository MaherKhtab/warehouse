// «قالب مهنتك» في تطبيق الجهاز: صاحب المحل يختار مهنته فتظهر خاناتها في أصنافه.
import { EDITION } from "@/core/edition";
import { currentTemplate } from "@/core/services/own-template";
import type { TenantCustomization } from "@/core/customization";
import { galleryFor } from "@/core/template-gallery";
import { ActionButton } from "@/components/ui/ActionForm";
import { Badge } from "@/components/ui/kit";
import { Card } from "@/components/ui/layout";
import { chooseTradeAction } from "@/server/actions/desktop";

export function TradeCard({ customization }: { customization: TenantCustomization }) {
  const choices = galleryFor(EDITION.id);
  const now = currentTemplate(customization, choices);
  return (
    <Card title="قالب مهنتك" icon="tag" description="اختر مهنتك فتظهر خاناتها عند إضافة الأصناف. بضاعتك وفواتيرك لا تتغير، وترجع متى شئت.">
      <ul className="divide-y divide-ink-900/10">
        {choices.map((t) => (
          <li key={t.id} className="flex items-center justify-between gap-4 py-3">
            <div className="min-w-0">
              <p className="font-semibold text-ink-900">{t.name}</p>
              <p className="text-sm leading-relaxed text-ink-600">{t.about}</p>
            </div>
            {now?.id === t.id ? <Badge tone="emerald">قالبك الآن</Badge> : <ActionButton action={chooseTradeAction} fields={{ trade: t.id }} label="اختره" />}
          </li>
        ))}
      </ul>
      {now ? <ActionButton action={chooseTradeAction} fields={{ trade: "" }} label="ارجع إلى الوضع العادي" variant="ghost" /> : null}
    </Card>
  );
}
