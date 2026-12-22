// نموذج عرض السعر (جديد أو تعديل) — يعرضه الخادم، والسطور بمحرر السطور.
import type { Quote, QuoteStatus } from "@/core/services/accounting/quotes";
import { saveQuoteAction } from "@/server/actions/accounting";
import { ActionForm } from "@/components/ui/ActionForm";
import { Field } from "@/components/ui/form";
import { inputClass } from "@/components/ui/styles";
import { LineEditor } from "./LineEditor";

export const QUOTE_TONE: Readonly<Record<QuoteStatus, "neutral" | "sky" | "emerald" | "rose">> = {
  draft: "neutral",
  sent: "sky",
  accepted: "emerald",
  cancelled: "rose",
};

export function QuoteForm({
  quote,
  parties,
  variants,
  taxes,
  places,
}: {
  quote?: Quote;
  parties: readonly { id: string; name: string }[];
  variants: readonly { id: string; sku: string; label: string }[];
  taxes: readonly { id: string; name: string }[];
  places: readonly { id: string; path: string; name: string }[];
}) {
  return (
    <ActionForm action={saveQuoteAction} submitLabel={quote ? "حفظ التعديل" : "حفظ عرض السعر"} resetOnSuccess={false}>
      {quote ? <input type="hidden" name="id" value={quote.id} /> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="العميل" hint="أو اكتب اسم زبون غير مسجل">
          <select name="partyId" defaultValue={quote?.partyId ?? ""} className={inputClass}>
            <option value="">زبون غير مسجل</option>
            {parties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="اسم الزبون">
          <input name="customerName" defaultValue={quote && !quote.partyId ? (quote.customerName ?? "") : ""} className={inputClass} />
        </Field>
        <Field label="هاتف الزبون" hint="لإرسال العرض بواتساب">
          <input name="customerPhone" inputMode="tel" defaultValue={quote?.customerPhone ?? ""} className={`${inputClass} ltr-value`} />
        </Field>
        <Field label="صالح حتى">
          <input type="date" name="validUntil" defaultValue={quote?.validUntil ?? ""} className={`${inputClass} ltr-value`} />
        </Field>
        <Field label="يُسلَّم من">
          <select name="locationId" defaultValue={quote?.locationId ?? places[0]?.id ?? ""} className={inputClass}>
            {places.map((l) => (
              <option key={l.id} value={l.id}>
                {l.path} — {l.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="خصم على العرض">
          <input name="discount" inputMode="decimal" defaultValue={quote && Number(quote.discount) ? Number(quote.discount) : ""} placeholder="0" className={`${inputClass} ltr-value`} />
        </Field>
      </div>
      <LineEditor
        initialRows={3}
        initialValues={quote?.lines.map((l) => ({
          variantId: l.variantId,
          quantity: String(Number(l.quantity)),
          unitPrice: String(Number(l.unitPrice)),
          discount: Number(l.discount) ? String(Number(l.discount)) : "",
          taxRuleId: l.taxRuleId ?? "",
        }))}
        columns={[
          { name: "variantId", label: "الصنف", kind: "select", placeholder: "اختر صنفاً", width: "minmax(0,2fr)", options: variants.map((v) => ({ value: v.id, label: `${v.sku} — ${v.label}` })) },
          { name: "quantity", label: "الكمية", kind: "number", width: "5rem" },
          { name: "unitPrice", label: "السعر", kind: "number", width: "6rem" },
          { name: "discount", label: "خصم", kind: "number", width: "5rem" },
          { name: "taxRuleId", label: "ضريبة", kind: "select", placeholder: "بلا", width: "6rem", options: taxes.map((t) => ({ value: t.id, label: t.name })) },
        ]}
      />
      <Field label="ملاحظات وشروط">
        <textarea name="notes" rows={2} defaultValue={quote?.notes ?? ""} className={inputClass} />
      </Field>
    </ActionForm>
  );
}
