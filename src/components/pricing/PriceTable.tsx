"use client";
// جدول التسعير: لكل صنف خانة دولار وخانة ليرة. الكتابة في إحداهما تحدد الطريقة، ويُحفظ ما تغيّر فقط.
// على الهاتف بطاقة لكل صنف بخانتين متجاورتين كاملتين؛ وشريط الحفظ يظهر حين يتغيّر شيء، فلا يغطي الأصناف وهي ساكنة.
import { useDeferredValue, useMemo, useState } from "react";
import { convertedPrice, parseAmount, type PriceFx } from "@/core/usd-pricing";
import type { PriceRow } from "@/core/services/usd-pricing";
import { count } from "@/lib/arabic";
import { SearchIndex } from "@/lib/search/engine";
import { linkUsdAction, savePricesAction } from "@/server/actions/usd-pricing";
import { FormStatus } from "@/components/ui/form";
import { btn, inputClass } from "@/components/ui/styles";
import { useFormAction } from "@/components/ui/use-form-action";
import { SearchBox } from "@/components/voice/SearchBox";

/** نص الخانتين كما كتبهما المستخدم. usd غير الفارغ يعني: يتبع الصرف. */
type Draft = { usd: string; local: string };
const LIMIT = 100;
const COLS = "md:grid-cols-[minmax(0,1fr)_9rem_10rem_7rem]";

export function PriceTable({ rows, fx, currency }: { rows: readonly PriceRow[]; fx: { rate: number; step: PriceFx["step"] } | null; currency: string }) {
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

  const index = useMemo(() => new SearchIndex(rows, (r) => ({ name: r.name, codes: [r.sku] })), [rows]);
  const query = useDeferredValue(q);
  const found = useMemo(() => (query.trim() ? index.search(query, rows.length).map((h) => h.item) : rows), [index, query, rows]);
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
  const dirty = edits.length > 0 || invalid > 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <SearchBox value={q} onChange={setQ} label="ابحث عن صنف" placeholder="ابحث عن صنف…" className="w-full sm:w-80" />
        {fx && unlinked.length ? (
          <form
            onSubmit={(e) => {
              if (window.confirm(`تحويل ${count(unlinked.length, "item")} إلى التسعير بالدولار بالسعر الحالي؟ لا تتغير الأسعار الآن، وتتبع سعر الصرف من بعد.`)) link.onSubmit(e);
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
      <FormStatus state={link.state} pending={link.pending} />

      <div role="table" aria-label="أسعار الأصناف" className="-mx-5 text-sm">
        <div role="row" className={`hidden gap-3 border-y border-ink-900/5 px-5 py-2.5 text-xs font-medium text-ink-500 md:grid ${COLS}`}>
          <span role="columnheader">الصنف</span>
          <span role="columnheader">بالدولار</span>
          <span role="columnheader">{currency}</span>
          <span role="columnheader">الطريقة</span>
        </div>
        {shown.map((r) => {
          const d = draftOf(r);
          const linked = d.usd.trim() !== "";
          const usd = parseAmount(d.usd);
          const same = linked && usd === r.priceUsd;
          const local = !linked ? d.local : same ? String(r.price) : usd !== null && fx ? String(convertedPrice(usd, fx.rate, fx.step)) : "";
          const bad = linked ? usd === null : parseAmount(d.local) === null;
          const changed = drafts[r.variantId] !== undefined;
          const set = (p: Partial<Draft>) => setDrafts((s) => ({ ...s, [r.variantId]: { ...d, ...p } }));
          return (
            <div role="row" key={r.variantId} className={`grid grid-cols-2 items-center gap-x-3 gap-y-2 border-b border-ink-900/5 px-5 py-3 md:py-2 ${COLS} ${changed ? "bg-gold/[0.06]" : ""}`}>
              <div role="cell" className="col-span-2 flex items-baseline justify-between gap-3 md:col-span-1 md:block">
                <span className="min-w-0 font-medium text-ink-900">{r.name}</span>
                <span className="ltr-value shrink-0 text-xs text-ink-500 md:block">{r.sku}</span>
              </div>
              <label role="cell" className="block min-w-0">
                <span className="mb-1 block text-xs text-ink-500 md:sr-only">بالدولار</span>
                <input value={d.usd} disabled={!fx} onChange={(e) => set({ usd: e.target.value, local })} inputMode="decimal" placeholder="—" aria-label={`سعر ${r.name} بالدولار`} aria-invalid={linked && bad} className={`${inputClass} ltr-value`} />
              </label>
              <label role="cell" className="block min-w-0">
                <span className="mb-1 block text-xs text-ink-500 md:sr-only">{currency}</span>
                <input value={local} onChange={(e) => set({ usd: "", local: e.target.value })} inputMode="decimal" aria-label={`سعر ${r.name} — ${currency}`} aria-invalid={!linked && bad} className={`${inputClass} ltr-value`} />
              </label>
              <span role="cell" className={`col-span-2 text-xs md:col-span-1 ${bad ? "text-rose-700" : linked ? "text-gold" : "text-ink-500 max-md:hidden"}`}>
                {bad ? "رقم غير صالح" : linked ? "يتبع سعر الصرف" : "سعر ثابت"}
              </span>
            </div>
          );
        })}
      </div>
      {found.length === 0 ? <p className="text-sm text-ink-500">لا أصناف تطابق «{q}».</p> : null}
      {found.length > shown.length ? (
        <button type="button" onClick={() => setAll(true)} className={btn("ghost", "sm")}>
          اعرض كل الأصناف ({found.length})
        </button>
      ) : null}

      <FormStatus state={save.state} pending={save.pending} />
      {dirty || save.pending ? (
        <form
          onSubmit={save.onSubmit}
          className="feedback-in sticky bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-20 flex items-center gap-2 rounded-2xl bg-night p-2.5 shadow-lift ring-1 ring-white/10 lg:bottom-4"
        >
          <input type="hidden" name="edits" value={JSON.stringify(edits)} />
          <button disabled={save.pending || edits.length === 0 || invalid > 0} className={`${btn("primary", "sm")} flex-1 sm:flex-none`}>
            {save.pending ? "جارٍ الحفظ…" : invalid > 0 ? "صحّح الرقم أولاً" : `احفظ ${count(edits.length, "edit")}`}
          </button>
          <button type="button" onClick={() => setDrafts({})} disabled={save.pending} className={btn("ghost", "sm")}>
            تراجع
          </button>
        </form>
      ) : null}
    </div>
  );
}
