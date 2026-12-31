// ترويسة الورق المطبوع باسم «مركز الهادي»: لا تظهر على الشاشة، ولا في بقية الإصدارات.
import { ALHADI_NAME } from "@/core/alhadi";
import { ALHADI, EDITION } from "@/core/edition";

export function PrintBrand() {
  if (!ALHADI) return null;
  return (
    <div className="mb-4 hidden items-center gap-3 border-b border-ink-900/20 pb-3 print:flex">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={EDITION.icons.png192} alt="" className="size-12" />
      <div>
        <p className="text-xl font-bold text-ink-900">{ALHADI_NAME}</p>
        <p className="text-xs text-ink-600">{EDITION.tagline}</p>
      </div>
    </div>
  );
}
