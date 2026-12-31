// ما يميّز الصنف في مهنته (رقم القطعة، السيارة، سنواتها، حالتها…): سطر يُعرض تحت اسمه، وكلمات يُبحث بها عنه.
// وحدة نقية: من تخصيص المتجر نفسه، فمتجر بلا خانات خاصة لا يتغير عنده شيء إلا البحث برقم القطعة.
import type { ResolvedField } from "./customization";
import { ALHADI } from "./edition";

export interface ItemFacts {
  /** «04465-0K240»، «تويوتا هايلوكس»، «2016–2023»، «جديدة». */
  readonly line: readonly string[];
  /** كل القيم للبحث، ومعها كل سنة داخل مدى السنوات: «هايلوكس 2018» يجد قطعة 2016–2023. */
  readonly words: string;
  /** رموز تُكتب أو تُمسح كما هي. */
  readonly codes: readonly string[];
}

export const NO_FACTS: ItemFacts = { line: [], words: "", codes: [] };

/** نص واحد لخيار في قائمة: الرمز وما يميّز الصنف، وكل قيمة معزولة الاتجاه. */
export const factsHint = (sku: string, facts: ItemFacts | undefined): string => [sku, ...(facts?.line ?? [])].map((x) => `\u2068${x}\u2069`).join(" · ");
const SHOWN = ALHADI ? 6 : 4;
const isCode = (s: string) => /^(?=.*\d)[A-Za-z0-9][A-Za-z0-9\-./]{3,39}$/.test(s);
const year = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 1900 && v <= 2100 ? v : null);

/** fields: خانات نموذج الصنف بترتيبها عند هذا المتجر. */
export function factsOf(fields: readonly ResolvedField[], attributes: Readonly<Record<string, unknown>>, custom: Readonly<Record<string, unknown>>): ItemFacts {
  const line: string[] = [];
  const words: string[] = [];
  const codes: string[] = [];
  const seen = fields.filter((f) => !f.hidden && f.source !== "core");
  const valueOf = (f: ResolvedField | undefined) => (f === undefined ? undefined : f.source === "custom" ? custom[f.key] : attributes[f.key]);
  for (let i = 0; i < seen.length; i++) {
    const f = seen[i]!;
    const v = valueOf(f);
    if (v === undefined || v === null || v === "" || v === false || typeof v === "object") continue;
    // خانة من قالب المتجر، أو خاصية جعلها إلزامية أو سمّاها باسم مهنته: تُعرض. الباقي للبحث وحده
    const own = f.source === "custom" || f.required !== f.defaultRequired || f.label !== f.defaultLabel;
    let text: string;
    if (v === true) text = f.label;
    else if (typeof v === "number") {
      const to = f.label.startsWith("من ") && seen[i + 1]?.label.startsWith("إلى ") ? year(valueOf(seen[i + 1])) : null;
      const from = year(v);
      if (from !== null && to !== null && to >= from) {
        text = `${from}–${to}`;
        for (let y = from; y <= Math.min(to, from + 60); y++) words.push(String(y));
        i++;
      } else {
        text = `${f.label} ${v}${f.def?.unit ? ` ${f.def.unit}` : ""}`;
        words.push(String(v));
      }
    } else {
      text = f.def?.options?.find((o) => o.value === v)?.label ?? String(v);
      words.push(text);
      if (isCode(text)) codes.push(text);
    }
    if (own && line.length < SHOWN) line.push(text);
  }
  return { line, words: words.join(" "), codes };
}
