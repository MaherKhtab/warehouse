"use client";
// ماذا يُطبع: بحث بالاسم أو الصوت أو الباركود واختيار من النتائج. القائمة المعروضة قصيرة مهما كبر المتجر،
// والمختار كله يُرسل في خانة واحدة مختصرة (packIds)، فلا يطول الرابط حتى يرفضه الخادم.
import { useDeferredValue, useMemo, useState } from "react";
import { packIds } from "@/core/barcode/labels";
import { count, type NounId } from "@/lib/arabic";
import { SearchIndex } from "@/lib/search/engine";
import { btn } from "@/components/ui/styles";
import { SearchBox } from "@/components/voice/SearchBox";

export interface LabelChoice {
  id: string;
  name: string;
  code: string;
  barcode?: string | null;
}

const SHOWN = 60;

export function LabelPicker({ name, title, noun, items, initial, placeholder }: { name: string; title: string; noun: NounId; items: readonly LabelChoice[]; initial: readonly string[]; placeholder: string }) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set(initial));
  const [q, setQ] = useState("");
  const query = useDeferredValue(q).trim();
  const index = useMemo(() => new SearchIndex(items, (i) => ({ name: i.name, codes: [i.code, i.barcode] })), [items]);
  const found = useMemo(() => (query ? index.search(query, 5000).map((h) => h.item) : items), [index, items, query]);
  const allFound = found.length > 0 && found.every((i) => picked.has(i.id));
  const set = (ids: readonly string[], on: boolean) =>
    setPicked((s) => {
      const next = new Set(s);
      for (const id of ids) if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  // المختار أولاً حين لا بحث: يراه المستخدم دون أن ينزل في القائمة
  const shown = (query ? found : [...found].sort((a, b) => Number(picked.has(b.id)) - Number(picked.has(a.id)))).slice(0, SHOWN);

  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 flex w-full items-center justify-between gap-2 text-sm font-medium text-ink-700">
        <span>
          {title} <span className="ltr-value text-ink-500">({items.length})</span>
        </span>
        {picked.size ? <span className="rounded-full bg-gold/15 px-2.5 py-0.5 text-xs font-semibold text-gold-soft">اخترت {count(picked.size, noun)}</span> : null}
      </legend>
      <input type="hidden" name={name} value={packIds([...picked], items.length)} />
      <SearchBox value={q} onChange={setQ} label={placeholder} placeholder={placeholder} best={(alternatives) => index.best(alternatives).text} onSubmit={() => shown[0] && index.search(query, 1)[0]?.exact && set([shown[0].id], true)} />
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {found.length ? (
          <button type="button" onClick={() => set(found.map((i) => i.id), !allFound)} className={btn("ghost", "xs")}>
            {allFound ? "إلغاء تحديدها" : query ? `تحديد النتائج (${found.length})` : "تحديد الكل"}
          </button>
        ) : null}
        {picked.size && !(allFound && !query) ? (
          <button type="button" onClick={() => setPicked(new Set())} className={btn("ghost", "xs")}>
            إلغاء كل التحديد
          </button>
        ) : null}
      </div>
      <ul className="max-h-72 space-y-0.5 overflow-y-auto overscroll-contain pe-1 text-sm">
        {shown.map((i) => (
          <li key={i.id}>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 transition-colors hover:bg-ink-50 has-[:checked]:bg-brand-400/10">
              <input type="checkbox" checked={picked.has(i.id)} onChange={(e) => set([i.id], e.target.checked)} className="size-4 shrink-0 accent-brand-500" />
              <span className="min-w-0 flex-1">
                <span className="block leading-snug text-ink-900 [overflow-wrap:anywhere]">{i.name}</span>
                <span className="ltr-value block text-xs text-ink-500">{i.barcode ?? i.code}</span>
              </span>
            </label>
          </li>
        ))}
        {found.length > SHOWN ? <li className="px-2 py-2 text-xs text-ink-500">يظهر أول {SHOWN} من {found.length}. ابحث للوصول إلى غيرها.</li> : null}
        {found.length === 0 ? <li className="px-2 py-3 text-ink-500">لا شيء يطابق «{query}»</li> : null}
      </ul>
    </fieldset>
  );
}
