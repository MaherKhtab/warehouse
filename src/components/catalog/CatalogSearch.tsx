"use client";
// بحث الأصناف في الصفحة: النتائج تتحدث أثناء الكتابة أو الكلام (الرابط يحمل البحث فيُشارك ويُحفظ).
// قارئ الباركود يكتب الرمز ثم Enter فتظهر النتيجة فوراً.
import { ALHADI } from "@/core/edition";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type Ref } from "react";
import { SearchBox } from "@/components/voice/SearchBox";

export function LiveSearch({
  q,
  hrefFor,
  label,
  placeholder,
  className,
  inputRef,
  autoFocus,
}: {
  /** البحث الحالي من الرابط. */
  q: string;
  hrefFor: (q: string) => string;
  label: string;
  placeholder?: string;
  className?: string;
  inputRef?: Ref<HTMLInputElement>;
  autoFocus?: boolean;
}) {
  const router = useRouter();
  const [text, setText] = useState(q);
  const [pending, startTransition] = useTransition();
  const sent = useRef(q);
  // بحث جاء من خارج الخانة (زر «امسح البحث»، رجوع المتصفح): الخانة تتبعه
  const [seen, setSeen] = useState(q);
  if (q !== seen) {
    setSeen(q);
    if (q !== text.trim()) setText(q);
  }
  useEffect(() => {
    sent.current = q;
  }, [q]);

  const go = (value: string) => {
    const term = value.trim();
    if (term === sent.current) return;
    sent.current = term;
    startTransition(() => router.replace(hrefFor(term), { scroll: false }));
  };
  const goRef = useRef(go);
  useEffect(() => {
    goRef.current = go;
  });
  useEffect(() => {
    const id = setTimeout(() => goRef.current(text), 320);
    return () => clearTimeout(id);
  }, [text]);

  return (
    <div className={className} aria-busy={pending}>
      <SearchBox value={text} onChange={setText} onSubmit={go} label={label} placeholder={placeholder ?? label} inputRef={inputRef} autoFocus={autoFocus} />
    </div>
  );
}

export function CatalogSearch({ q, sector, part }: { q: string; sector?: string; /** قسم القطع المفتوح: البحث يبقى داخله. */ part?: string }) {
  return (
    <LiveSearch
      q={q}
      hrefFor={(term) => {
        const p = new URLSearchParams();
        if (sector) p.set("sector", sector);
        if (part) p.set("part", part);
        if (term) p.set("q", term);
        return p.size ? `/catalog?${p}` : "/catalog";
      }}
      label="ابحث في الأصناف"
      placeholder={ALHADI ? "الاسم أو رقم القطعة أو الباركود" : "ابحث بالاسم أو الباركود، أو قله"}
    />
  );
}
