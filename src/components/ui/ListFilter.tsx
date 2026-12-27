"use client";
// بحث فوري بالكتابة أو الصوت في قائمة معروضة: يُخفي ما لا يطابق ويقول كم وجد. الصفوف تبقى من الخادم كما هي،
// ويُعرف كل صف بـ data-key. يظهر حين تطول القائمة فقط.
import { useDeferredValue, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { SearchIndex } from "@/lib/search/engine";
import { SearchBox } from "@/components/voice/SearchBox";

export interface FilterEntry {
  key: string;
  name: string;
  codes?: readonly (string | null | undefined)[];
  extra?: readonly (string | null | undefined)[];
}

export function ListFilter({
  entries,
  label,
  placeholder,
  min = 8,
  children,
}: {
  entries: readonly FilterEntry[];
  label: string;
  placeholder?: string;
  /** أقل عدد يستحق خانة بحث. */
  min?: number;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState("");
  const query = useDeferredValue(q).trim();
  const index = useMemo(() => new SearchIndex(entries, (e) => ({ name: e.name, codes: e.codes, extra: e.extra?.map((x) => x ?? "") })), [entries]);
  const keys = useMemo(() => (query ? new Set(index.search(query, 5000).map((h) => h.item.key)) : null), [index, query]);

  useLayoutEffect(() => {
    for (const row of box.current?.querySelectorAll<HTMLElement>("[data-key]") ?? []) row.hidden = keys !== null && !keys.has(row.dataset.key ?? "");
    // مجموعة (موقع أو يوم) لم يبق منها صف تختفي مع عنوانها
    for (const group of box.current?.querySelectorAll<HTMLElement>("[data-group]") ?? []) group.hidden = keys !== null && !group.querySelector("[data-key]:not([hidden])");
  });

  return (
    <div className="space-y-3">
      {entries.length >= min ? (
        <SearchBox value={q} onChange={setQ} label={label} placeholder={placeholder ?? label} best={(alternatives) => index.best(alternatives).text} />
      ) : null}
      {keys ? (
        <p role="status" className="text-xs text-ink-500">
          {keys.size ? `النتائج: ${keys.size} من ${entries.length}` : `لا شيء يطابق «${query}»`}
        </p>
      ) : null}
      <div ref={box} hidden={keys?.size === 0}>
        {children}
      </div>
    </div>
  );
}
