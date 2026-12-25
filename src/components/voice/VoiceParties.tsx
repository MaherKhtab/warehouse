"use client";
// الصوت عند الزبائن: يملأ نموذج السند أو الزبون الجديد بجملة واحدة، والحفظ يبقى بزر المستخدم.
import { useRef } from "react";
import { interpretParty, interpretVoucher, type CashBox, type Named } from "@/lib/voice/parties";
import { VoiceInput } from "./VoiceInput";

/** يكتب القيم في حقول النموذج المحيط (حقول غير متحكَّم بها). */
function fill(from: HTMLElement | null, values: Readonly<Record<string, string>>) {
  const form = from?.closest("form");
  if (!form) return;
  for (const [name, value] of Object.entries(values)) {
    const el = form.elements.namedItem(name);
    if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) {
      el.value = value;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }
}

const fmt = (n: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(n);

export function VoiceVoucher({ currency, ...ctx }: { parties: readonly Named[]; accounts: readonly Named[]; expenseAccountId?: string; cash: readonly CashBox[]; currency: string }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div ref={ref}>
      <VoiceInput
        label="سجّل السند بالصوت"
        hint="قل: «قبضت من أبو أحمد خمسين ألف» أو «دفعت كهربا تلاتين ألف»"
        unknown={(t) => {
          const r = interpretVoucher(t, ctx);
          return r.ok ? "" : r.problem;
        }}
        describe={(t) => {
          const r = interpretVoucher(t, ctx);
          if (!r.ok) return null;
          const i = r.intent;
          return (
            <>
              {i.kind === "receipt" ? "قبض من" : "دفع إلى"} <strong className="text-ink-900">{i.targetName}</strong> بمبلغ{" "}
              <strong className="ltr-value text-ink-900">
                {fmt(i.amount)} {i.usd ? "USD" : currency}
              </strong>
            </>
          );
        }}
        onConfirm={(t) => {
          const r = interpretVoucher(t, ctx);
          if (r.ok) fill(ref.current, { kind: r.intent.kind, target: r.intent.target, amount: String(r.intent.amount), cashAccountId: r.intent.cashAccountId, memo: t });
        }}
      />
    </div>
  );
}

export function VoiceParty() {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div ref={ref}>
      <VoiceInput
        label="أضف زبوناً بالصوت"
        hint="قل: «زبون جديد محلات الياسمين رقمه 0944300400»"
        unknown="لم أسمع الاسم."
        describe={(t) => {
          const p = interpretParty(t);
          return p ? (
            <>
              {p.kind === "supplier" ? "مورد" : "زبون"}: <strong className="text-ink-900">{p.name}</strong>
              {p.phone ? <span className="ltr-value ms-2">{p.phone}</span> : null}
            </>
          ) : null;
        }}
        onConfirm={(t) => {
          const p = interpretParty(t);
          if (p) fill(ref.current, { kind: p.kind, name: p.name, ...(p.phone ? { phone: p.phone } : {}) });
        }}
      />
    </div>
  );
}
