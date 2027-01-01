// ترويسة الورق المطبوع باسم «مركز الهادي» وهاتفه وعنوانه: لا تظهر على الشاشة، ولا في بقية الإصدارات.
import { ALHADI_NAME } from "@/core/alhadi";
import { ALHADI, EDITION } from "@/core/edition";
import type { Paper } from "@/core/services/paper";

export function PrintBrand({ paper }: { paper: Paper | null }) {
  if (!ALHADI) return null;
  return (
    <div className="mb-5 hidden items-center gap-4 border-b-2 border-ink-900 pb-4 print:flex">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={EDITION.icons.png192} alt="" className="size-16" />
      <div className="flex-1">
        <p className="font-display text-2xl font-bold text-ink-900">{ALHADI_NAME}</p>
        <p className="text-sm text-ink-700">{EDITION.tagline}</p>
      </div>
      {paper?.phone || paper?.address ? <div className="max-w-[16rem] text-end text-sm text-ink-900">{paper.phone ? <p><bdi className="font-semibold">{paper.phone}</bdi></p> : null}{paper.address ? <p>{paper.address}</p> : null}</div> : null}
    </div>
  );
}
