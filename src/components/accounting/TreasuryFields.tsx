"use client";
// التحويل والصرافة وسعر اليوم: المبلغ المستلم يُطلب حين تختلف العملتان فقط، وسعر الصرف المعروض سعر العملة المختارة.
import { useState } from "react";
import { currencyName, currencyShort, currencyUnit } from "@/core/accounting/currency";
import { parseNumber } from "@/lib/numbers";
import { Field } from "@/components/ui/form";
import { Picker } from "@/components/ui/Picker";
import { inputClass } from "@/components/ui/styles";

export interface Box {
  id: string;
  name: string;
  /** null = العملة الأساسية. */
  currency: string | null;
}

const fmt = (n: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: n < 1 ? 6 : 2 }).format(n);

export function TransferFields({ boxes, baseCurrency, today }: { boxes: readonly Box[]; baseCurrency: string; today: string }) {
  const [from, setFrom] = useState(boxes[0]?.id ?? "");
  const [to, setTo] = useState(boxes[1]?.id ?? "");
  const [sent, setSent] = useState("");
  const [got, setGot] = useState("");
  const money = (id: string) => boxes.find((b) => b.id === id)?.currency ?? baseCurrency;
  const [a, b] = [money(from), money(to)];
  const exchange = from !== "" && to !== "" && a !== b;
  const s = parseNumber(sent) ?? 0;
  const g = parseNumber(got) ?? 0;
  // السعر يُقال دائماً بالعملة الأقوى: «كل دولار = 14,900 ليرة»
  const rate = exchange && s > 0 && g > 0 ? (g >= s ? `كل ${currencyUnit(a)} = ${fmt(g / s)} ${currencyUnit(b)}` : `كل ${currencyUnit(b)} = ${fmt(s / g)} ${currencyUnit(a)}`) : undefined;
  const list = (skip: string) =>
    boxes
      .filter((x) => x.id !== skip)
      .map((x) => (
        <option key={x.id} value={x.id}>
          {x.name} ({currencyShort(x.currency ?? baseCurrency)})
        </option>
      ));
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="من">
        <select
          name="fromAccountId"
          required
          value={from}
          onChange={(e) => {
            if (e.target.value === to) setTo(from);
            setFrom(e.target.value);
          }}
          className={inputClass}
        >
          {list("")}
        </select>
      </Field>
      <Field label="إلى">
        <select name="toAccountId" required value={to} onChange={(e) => setTo(e.target.value)} className={inputClass}>
          {to ? null : <option value="">اختر</option>}
          {list(from)}
        </select>
      </Field>
      <Field label={`المبلغ المرسل (${currencyShort(a)})`}>
        <input name="fromAmount" required inputMode="decimal" autoComplete="off" value={sent} onChange={(e) => setSent(e.target.value)} className={`${inputClass} ltr-value`} />
      </Field>
      {exchange ? (
        <Field label={`المبلغ المستلم (${currencyShort(b)})`} hint={rate ?? "كم صار بعد الصرافة"}>
          <input name="toAmount" required inputMode="decimal" autoComplete="off" value={got} onChange={(e) => setGot(e.target.value)} className={`${inputClass} ltr-value`} />
        </Field>
      ) : null}
      <Field label="التاريخ">
        <input type="date" name="date" defaultValue={today} className={`${inputClass} ltr-value`} />
      </Field>
      <Field label="البيان">
        <input name="memo" autoComplete="off" className={inputClass} />
      </Field>
    </div>
  );
}

export function RateFields({ currencies, rates, baseCurrency, today }: { currencies: readonly string[]; rates: Readonly<Record<string, string>>; baseCurrency: string; today: string }) {
  const [currency, setCurrency] = useState(currencies[0] ?? "USD");
  const last = rates[currency];
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <Field label="العملة">
        <select name="currency" value={currency} onChange={(e) => setCurrency(e.target.value)} className={inputClass}>
          {currencies.map((c) => (
            <option key={c} value={c}>
              {currencyName(c)}
            </option>
          ))}
        </select>
      </Field>
      <Field label={`السعر بـ${currencyName(baseCurrency)}`} hint={last ? `آخر سعر ${fmt(Number(last))}` : undefined}>
        <input key={currency} name="rate" required inputMode="decimal" autoComplete="off" defaultValue={last ? String(Number(last)) : ""} className={`${inputClass} ltr-value`} />
      </Field>
      <Field label="التاريخ">
        <input type="date" name="date" defaultValue={today} className={`${inputClass} ltr-value`} />
      </Field>
    </div>
  );
}

const BANKED = { in: "وارد من عميل", out: "صادر لمورد" } as const;

/** اتجاه الشيك وصاحبه: الوارد من العملاء، والصادر للموردين. */
export function ChequePartyFields({ parties }: { parties: readonly { id: string; name: string; phone: string | null; kind: "customer" | "supplier" | "both" }[] }) {
  const [direction, setDirection] = useState<"in" | "out">("in");
  const wanted = direction === "in" ? "customer" : "supplier";
  const list = parties.filter((p) => p.kind === wanted || p.kind === "both");
  return (
    <>
      <Field label="الاتجاه">
        <select name="direction" value={direction} onChange={(e) => setDirection(e.target.value as "in" | "out")} className={inputClass}>
          <option value="in">{BANKED.in}</option>
          <option value="out">{BANKED.out}</option>
        </select>
      </Field>
      <PartyPick key={direction} label={direction === "in" ? "العميل" : "المورد"} parties={list} />
    </>
  );
}

function PartyPick({ label, parties }: { label: string; parties: readonly { id: string; name: string; phone: string | null }[] }) {
  const [options] = useState(() => parties.map((p) => ({ value: p.id, label: p.name, hint: p.phone ?? undefined, codes: [p.phone] })));
  return (
    <Field label={label} hint={options.length ? undefined : `لا أسماء بعد. أضفها من «العملاء والموردون».`}>
      <Picker name="partyId" options={options} required label={label} placeholder="اختر الاسم" />
    </Field>
  );
}
