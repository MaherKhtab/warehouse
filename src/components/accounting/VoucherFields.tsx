"use client";
// خانات السند يتبع بعضها بعضاً: قبض أو دفع، ثم ممّن أو لمن، ثم المبلغ. سعر الصرف يظهر لصندوق العملة وحده،
// والفواتير المعروضة للسداد هي فواتير الشخص المختار المفتوحة وحدها. وجملة بالصوت تملؤها كلها.
import { useMemo, useState } from "react";
import { currencyShort, currencyUnit } from "@/core/accounting/currency";
import { numberText, parseNumber } from "@/lib/numbers";
import { Field } from "@/components/ui/form";
import { Picker, type PickOption } from "@/components/ui/Picker";
import { Segmented } from "@/components/ui/Segmented";
import { inputClass } from "@/components/ui/styles";
import { VoiceVoucher } from "@/components/voice/VoiceParties";

export interface OpenInvoice {
  id: string;
  number: string;
  partyId: string | null;
  kind: "receipt" | "payment";
  open: string;
}

const fmt = (n: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(n);
const KIND = { customer: "عميل", supplier: "مورد", both: "عميل ومورد" } as const;

export function VoucherFields({
  parties,
  accounts,
  expenseAccountId,
  cash,
  invoices,
  rates,
  baseCurrency,
  today,
}: {
  parties: readonly { id: string; name: string; phone: string | null; kind: keyof typeof KIND }[];
  accounts: readonly { id: string; name: string; code: string }[];
  expenseAccountId?: string;
  cash: readonly { id: string; name: string; currency: string | null }[];
  invoices: readonly OpenInvoice[];
  rates: Readonly<Record<string, string>>;
  baseCurrency: string;
  today: string;
}) {
  const [kind, setKind] = useState<"receipt" | "payment">("receipt");
  const [target, setTarget] = useState("");
  const [cashId, setCashId] = useState(cash.find((c) => !c.currency)?.id ?? cash[0]?.id ?? "");
  const [amount, setAmount] = useState("");
  const [rate, setRate] = useState<string | null>(null);
  const [invoiceId, setInvoiceId] = useState("");
  const [memo, setMemo] = useState("");

  const options = useMemo<PickOption[]>(
    () => [
      ...parties.map((p) => ({ value: `party:${p.id}`, label: p.name, hint: KIND[p.kind], codes: [p.phone] })),
      ...accounts.map((a) => ({ value: `account:${a.id}`, label: a.name, hint: `حساب ${a.code}`, codes: [a.code] })),
    ],
    [accounts, parties],
  );
  const box = cash.find((c) => c.id === cashId);
  const foreign = box?.currency ?? null;
  const usedRate = rate ?? (foreign ? (rates[foreign] ?? "") : "");
  const open = invoices.filter((i) => i.kind === kind && i.partyId && target === `party:${i.partyId}`);
  const chosen = open.some((i) => i.id === invoiceId) ? invoiceId : "";
  const inBase = foreign ? (parseNumber(amount) ?? 0) * (parseNumber(usedRate) ?? 0) : 0;

  function pay(id: string) {
    setInvoiceId(id);
    const inv = open.find((i) => i.id === id);
    if (inv && !foreign) setAmount(String(Number(inv.open)));
  }

  return (
    <>
      <VoiceVoucher
        parties={parties}
        accounts={accounts}
        expenseAccountId={expenseAccountId}
        cash={cash}
        currency={currencyUnit(baseCurrency)}
        onFill={(v, said) => {
          setKind(v.kind);
          setTarget(v.target);
          setCashId(v.cashAccountId);
          setAmount(String(v.amount));
          setInvoiceId("");
          setMemo(said);
        }}
      />
      <Segmented
        label="نوع السند"
        value={kind}
        onChange={(k) => {
          setKind(k);
          setInvoiceId("");
        }}
        options={[
          { value: "receipt", label: "قبض: دخل الصندوق" },
          { value: "payment", label: "دفع: خرج من الصندوق" },
        ]}
      />
      <input type="hidden" name="kind" value={kind} />
      <Field label={kind === "receipt" ? "من" : "إلى"}>
        <Picker name="target" options={options} native={0} required value={target} onChange={setTarget} label={kind === "receipt" ? "من" : "إلى"} placeholder="عميل، مورد، أو حساب مصروف" />
      </Field>
      {open.length ? (
        <Field label="يُسدَّد من فاتورة">
          <select name="invoiceId" value={chosen} onChange={(e) => pay(e.target.value)} className={inputClass}>
            <option value="">على الحساب، بلا فاتورة محددة</option>
            {open.map((i) => (
              <option key={i.id} value={i.id}>
                {i.number}، المتبقي {fmt(Number(i.open))}
              </option>
            ))}
          </select>
        </Field>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={foreign ? `المبلغ (${currencyUnit(foreign)})` : "المبلغ"}>
          <input name="amount" required inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${inputClass} ltr-value`} />
        </Field>
        {cash.length === 1 ? <input type="hidden" name="cashAccountId" value={cashId} /> : (
        <Field label="الصندوق أو البنك">
          <select
            name="cashAccountId"
            required
            value={cashId}
            onChange={(e) => {
              setCashId(e.target.value);
              setRate(null);
            }}
            className={inputClass}
          >
            {cash.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
                {a.currency ? ` (${currencyShort(a.currency)})` : ""}
              </option>
            ))}
          </select>
        </Field>
        )}
        {foreign ? (
          <Field label="سعر الصرف" hint={inBase > 0 ? `يساوي ${fmt(inBase)} ${currencyUnit(baseCurrency)}` : `كم ${currencyUnit(baseCurrency)} مقابل كل ${currencyUnit(foreign)}`}>
            <input name="exchangeRate" required inputMode="decimal" autoComplete="off" value={usedRate} onChange={(e) => setRate(numberText(e.target.value) ? e.target.value : "")} className={`${inputClass} ltr-value`} />
          </Field>
        ) : null}
        <Field label="التاريخ">
          <input type="date" name="date" defaultValue={today} className={`${inputClass} ltr-value`} />
        </Field>
      </div>
      <Field label="البيان">
        <input name="memo" autoComplete="off" value={memo} onChange={(e) => setMemo(e.target.value)} className={inputClass} />
      </Field>
    </>
  );
}
