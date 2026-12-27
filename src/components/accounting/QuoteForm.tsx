// نموذج عرض السعر (جديد أو تعديل) — يعرضه الخادم، والسطور والإجمالي في InvoiceLines بقواعد الفاتورة نفسها.
import { currencyUnit } from "@/core/accounting/currency";
import type { PosItem } from "@/core/services/accounting/pos";
import type { Quote, QuoteStatus } from "@/core/services/accounting/quotes";
import { saveQuoteAction } from "@/server/actions/accounting";
import { ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { inputClass } from "@/components/ui/styles";
import { InvoiceLines, type InvoiceTax } from "./InvoiceLines";
import { QuoteCustomer } from "./QuoteCustomer";

export const QUOTE_TONE: Readonly<Record<QuoteStatus, "neutral" | "sky" | "emerald" | "rose">> = {
  draft: "neutral",
  sent: "sky",
  accepted: "emerald",
  cancelled: "rose",
};

export function QuoteForm({
  quote,
  parties,
  catalog,
  taxes,
  places,
  decimals,
  currency,
}: {
  quote?: Quote;
  parties: readonly { id: string; name: string; phone: string | null }[];
  catalog: readonly PosItem[];
  taxes: readonly InvoiceTax[];
  places: readonly { id: string; path: string; name: string }[];
  decimals: number;
  currency: string;
}) {
  return (
    <ActionForm action={saveQuoteAction} submitLabel={quote ? "حفظ التعديل" : "حفظ عرض السعر"} resetOnSuccess={false}>
      {quote ? <input type="hidden" name="id" value={quote.id} /> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <QuoteCustomer
          parties={parties.map((p) => ({ id: p.id, name: p.name, phone: p.phone }))}
          partyId={quote?.partyId ?? ""}
          name={quote && !quote.partyId ? (quote.customerName ?? "") : ""}
          phone={quote?.customerPhone ?? ""}
        />
        <Field label="صالح حتى">
          <input type="date" name="validUntil" defaultValue={quote?.validUntil ?? ""} className={`${inputClass} ltr-value`} />
        </Field>
        <Field label="يُسلَّم من">
          <select name="locationId" defaultValue={quote?.locationId ?? places[0]?.id ?? ""} className={inputClass}>
            {places.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <InvoiceLines
        items={catalog.map((v) => ({
          value: v.id,
          label: v.fullName,
          hint: `${v.sku} · متوفر ${Number(v.onHand)}`,
          codes: [v.sku, v.barcode],
          price: v.price,
          onHand: Number(v.onHand),
          trackSerial: v.trackSerial,
          serials: v.serials,
        }))}
        taxes={taxes.map((t) => ({ id: t.id, name: t.name, rate: t.rate, priceIncludesTax: t.priceIncludesTax }))}
        mode="quote"
        decimals={decimals}
        currency={currencyUnit(currency)}
        initial={quote?.lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity, unitPrice: l.unitPrice, discount: l.discount, taxRuleId: l.taxRuleId ?? "" }))}
        initialDiscount={quote?.discount}
      />
      <Field label="ملاحظات وشروط">
        <textarea name="notes" rows={2} defaultValue={quote?.notes ?? ""} className={inputClass} />
      </Field>
    </ActionForm>
  );
}
