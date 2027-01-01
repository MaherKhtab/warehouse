// الفاتورة على الورق: تُطبع وحدها بدل شاشة الفاتورة. ما قيمته صفر (خصم، ضريبة) لا يُطبع.
import { INVOICE_KIND_LABELS, type Invoice } from "@/core/services/accounting/documents";
import type { Paper } from "@/core/services/paper";
import { Amount } from "@/components/accounting/shared";
import { PrintBrand } from "@/components/ui/PrintBrand";

export function InvoicePaper({ inv, paper, phone, decimals, currency }: { inv: Invoice; paper: Paper; phone: string | null; decimals: number; currency: string }) {
  const cell = "border-b border-ink-900/20 px-2 py-2 align-top";
  const totals: [string, string][] = [
    ...(Number(inv.discountTotal) ? [["المجموع", inv.grossTotal], ["الخصم", inv.discountTotal]] as [string, string][] : []),
    ...(Number(inv.taxTotal) ? [["الضريبة", inv.taxTotal]] as [string, string][] : []),
  ];
  const sale = inv.kind === "sale" || inv.kind === "sale_return";
  return (
    <div className="hidden text-ink-900 print:block" data-paper>
      <PrintBrand paper={paper} />
      <div className="mb-5 flex items-start justify-between gap-8">
        <div>
          <p className="text-sm text-ink-600">{sale ? "الزبون" : "المورد"}</p>
          <p className="text-lg font-semibold">{inv.partyName ?? "زبون نقدي"}</p>
          {phone ? <p className="ltr-value text-sm">{phone}</p> : null}
        </div>
        <div className="text-end">
          <p className="text-2xl font-bold">{INVOICE_KIND_LABELS[inv.kind]}</p>
          <p>رقم <bdi className="font-semibold">{inv.displayNumber}</bdi></p>
          <p className="text-sm"><bdi>{inv.date}</bdi>، {inv.paymentMode === "cash" ? "نقداً" : "على الحساب"}{inv.dueDate && inv.paymentMode === "credit" ? <>، تستحق <bdi>{inv.dueDate}</bdi></> : null}</p>
        </div>
      </div>
      <table className="w-full border-collapse text-sm">
        <thead className="table-header-group"><tr className="bg-ink-100 text-start">{["#", "الصنف", "الكمية", "السعر", "المجموع"].map((h, i) => <th key={h} scope="col" className={`px-2 py-2 font-semibold !text-ink-900 ${i > 1 ? "text-end" : "text-start"}`}>{h}</th>)}</tr></thead>
        <tbody>
          {inv.lines.map((l) => (
            <tr key={l.id} className="break-inside-avoid">
              <td className={cell}>{l.lineNo}</td>
              <td className={`${cell} w-full`}><span className="font-medium">{l.name}</span> <bdi className="text-xs text-ink-600">{l.sku}</bdi></td>
              <td className={`${cell} text-end tabular-nums`}>{Number(l.quantity)}</td>
              <td className={`${cell} text-end`}><Amount value={l.unitPrice} decimals={decimals} /></td>
              <td className={`${cell} text-end font-semibold`}><Amount value={l.lineTotal} decimals={decimals} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="break-inside-avoid">
        <dl className="ms-auto mt-4 grid w-72 grid-cols-[1fr_auto] gap-y-1.5">
          {totals.map(([k, v]) => <div key={k} className="contents"><dt>{k}</dt><dd className="text-end"><Amount value={v} decimals={decimals} /></dd></div>)}
          <dt className="border-t-2 border-ink-900 pt-2 text-lg font-bold">الإجمالي</dt>
          <dd className="border-t-2 border-ink-900 pt-2 text-end text-lg font-bold"><Amount value={inv.total} decimals={decimals} currency={currency} /></dd>
          {inv.paymentMode === "credit" && Number(inv.openAmount) > 0 ? <><dt>المتبقي</dt><dd className="text-end font-semibold"><Amount value={inv.openAmount} decimals={decimals} /></dd></> : null}
        </dl>
        <div className="mt-14 grid grid-cols-2 gap-16 text-sm">{["توقيع المركز", sale ? "توقيع الزبون" : "توقيع المورد"].map((x) => <p key={x} className="border-t border-ink-900/40 pt-2 text-center">{x}</p>)}</div>
        <p className="mt-8 text-center text-sm text-ink-700">{paper.note || "شكراً لتعاملكم معنا."}</p>
      </div>
    </div>
  );
}
