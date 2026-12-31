// سطر ما يميّز الصنف في مهنته تحت اسمه. كل قيمة معزولة الاتجاه: رقم قطعة لاتيني بين كلمات عربية لا يقلب ترتيبها.
import { Fragment } from "react";

export function FactsLine({ line, className = "mt-1 block text-xs leading-relaxed text-ink-700" }: { line: readonly string[] | undefined; className?: string }) {
  if (!line?.length) return null;
  return (
    <span className={className}>
      {line.map((x, i) => <Fragment key={x}>{i ? " · " : null}<bdi className={/^\d{4}–\d{4}$/.test(x) ? "whitespace-nowrap" : undefined}>{x}</bdi></Fragment>)}
    </span>
  );
}
