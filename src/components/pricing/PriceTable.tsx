"use client";
// جدول التسعير: لكل صنف خانة دولار وخانة ليرة. الكتابة في إحداهما تحدد الطريقة، ويُحفظ ما تغيّر فقط.
import { useMemo, useState } from "react";
import { convertedPrice, parseAmount } from "@/core/usd-pricing";
import type { PriceRow } from "@/core/services/usd-pricing";
import { linkUsdAction, savePricesAction } from "@/server/actions/usd-pricing";
import { FormStatus } from "@/components/ui/form";
import { btn, inputClass } from "@/components/ui/styles";
import { useFormAction } from "@/components/ui/use-form-action";
import type { Fx } from "./PriceFields";

/** نص الخانتين كما كتبهما المستخدم. usd غير الفارغ يعني: يتبع الصرف. */
type Draft = { usd: string; local: string };
const LIMIT = 100;

export function PriceTable({ rows, fx, currency }: { rows: readonly PriceRow[]; fx: Fx | null; currency: string }) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const save = useFormAction(savePricesAction);
  const link = useFormAction(linkUsdAction);
  // بعد الحفظ تصل الصفوف الجديدة من الخادم: نفرغ المسودات مرة لكل نجاح
  const doneAt = save.state.status === "ok" ? save.state.at : 0;
  const [cleared, setCleared] = useState(0);
  if (doneAt !== cleared) {
    setCleared(doneAt);
    if (doneAt) setDrafts({});
  }

  const found = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return rows.filter((r) => words.every((w) => `${r.name} ${r.sku}`.toLowerCase().includes(w)));
  }, [rows, q]);
  const shown = all ? found : found.slice(0, LIMIT);
  const unlinked = rows.filter((r) => r.priceUsd === null && r.price > 0);

  const draftOf = (r: PriceRow): Draft => drafts[r.variantId] ?? { usd: r.priceUsd === null ? "" : String(r.priceUsd), local: String(r.price) };
  const edits: { variantId: string; usd: number | null; price: number | null }[] = [];
  let invalid = 0;
  for (const r of rows) {
    const d = drafts[r.variantId];
    if (!d) continue;
    const linked = d.usd.trim() !== "";
    const usd = linked ? parseAmount(d.usd) : null;
    const price = linked ? null : parseAmount(d.local);
    if (linked ? usd === null : price === null) invalid++;
    else if (linked ? usd !== r.priceUsd : r.priceUsd !== null || price !== r.price) edits.push({ variantId: r.variantId, usd, price });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث عن صنف…" aria-label="ابحث عن صنف" className={`${inputClass} sm:!w-72`} />
        {fx && unlinked.length ? (
          <form
            onSubmit={(e) => {
              if (window.confirm(`تحويل ${unlinked.length} صنفاً إلى التسعير بالدولار بسعرها الحالي؟ أسعارها لا تتغير الآن، وتتبع سعر الصرف من بعد.`)) link.onSubmit(e);
              else e.preventDefault();
            }}
          >
            {unlinked.slice(0, 1000).map((r) => (
              <input key={r.variantId} type="hidden" name="variantId" value={r.variantId} />
            ))}
            <button disabled={link.pending || edits.length > 0} className={btn("secondary", "sm")}>
              {link.pending ? "جارٍ التحويل…" : `حوّل الكل إلى الدولار (${Math.min(unlinked.length, 1000)})`}
            </button>
          </form>
        ) : null}
      </div>
      <FormStatus state={link.state} />

      <div className="-mx-5 overflow-x-auto">
        <table className="w-full min-w-[34rem] text-sm">
          <thead className="border-y border-ink-900/5 text-xs text-ink-500">
            <tr>
              <th scope="col" className="px-5 py-2.5 text-start font-medium">الصنف</th>
              <th scope="col" className="w-36 px-3 py-2.5 text-start font-medium">بالدولار</th>
              <th scope="col" className="w-40 px-3 py-2.5 text-start font-medium">{currency}</th>
              <th scope="col" className="w-32 px-5 py-2.5 text-start font-medium">الطريقة</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const d = draftOf(r);
              const linked = d.usd.trim() !== "";
              const usd = parseAmount(d.usd);
              const same = linked && usd === r.priceUsd;
              const local = !linked ? d.local : same ? String(r.price) : usd !== null && fx ? String(convertedPrice(usd, fx.rate, fx.step)) : "";
              const bad = linked ? usd === null : parseAmount(d.local) === null;
              const set = (p: Partial<Draft>) => setDrafts((s) => ({ ...s, [r.variantId]: { ...d, ...p } }));
              return (
                <tr key={r.variantId} className="border-b border-ink-900/5">
                  <td className="px-5 py-2">
                    <span className="block font-medium text-ink-900">{r.name}</span>
                    <span className="ltr-value text-xs text-ink-500">{r.sku}</span>
                  </td>
                  <td className="px-3 py-2">
                    <input value={d.usd} disabled={!fx} onChange={(e) => set({ usd: e.target.value, local })} inputMode="decimal" placeholder="—" aria-label={`سعر ${r.name} بالدولار`} aria-invalid={linked && bad} className={`${inputClass} ltr-value`} />
                  </td>
                  <td className="px-3 py-2">
                    <input value={local} onChange={(e) => set({ usd: "", local: e.target.value })} inputMode="decimal" aria-label={`سعر ${r.name} — ${currency}`} aria-invalid={!linked && bad} className={`${inputClass} ltr-value`} />
                  </td>
                  <td className={`px-5 py-2 text-xs ${bad ? "text-rose-700" : linked ? "text-gold" : "text-ink-500"}`}>{bad ? "رقم غير صالح" : linked ? "يتبع الصرف" : "سعر ثابت"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {found.length === 0 ? <p className="text-sm text-ink-500">لا أصناف تطابق البحث.</p> : null}
      {found.length > shown.length ? (
        <button type="button" onClick={() => setAll(true)} className={btn("ghost", "sm")}>
          اعرض كل الأصناف ({found.length})
        </button>
      ) : null}

      <form onSubmit={save.onSubmit} className="sticky bottom-20 flex flex-wrap items-center gap-3 rounded-2xl bg-night px-4 py-3 shadow-lift lg:bottom-4">
        <input type="hidden" name="edits" value={JSON.stringify(edits)} />
        <button disabled={save.pending || edits.length === 0 || invalid > 0} className={btn("primary", "sm")}>
          {save.pending ? "جارٍ الحفظ…" : edits.length ? `احفظ ${edits.length} تعديلاً` : "احفظ"}
        </button>
        {Object.keys(drafts).length ? (
          <button type="button" onClick={() => setDrafts({})} className={btn("ghost", "sm")}>
            تراجع
          </button>
        ) : null}
        <FormStatus state={save.state} />
      </form>
    </div>
  );
}
