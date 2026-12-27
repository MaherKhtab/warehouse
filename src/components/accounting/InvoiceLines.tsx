"use client";
// سطور الفاتورة وعرض السعر: الصنف بالكتابة أو الصوت أو الباركود، وسعره يأتي وحده، والإجمالي يُحسب أثناء الكتابة
// بقواعد الحفظ نفسها (core/accounting/totals). جملة واحدة تملأ عدة سطور: «تلات كاسات وغلاية وخمس صحون».
// كل سطر يرسل خاناته كلها بالترتيب، والسطر بلا صنف يتجاهله الخادم.
import { useState } from "react";
import { draftTotals } from "@/core/accounting/totals";
import { count } from "@/lib/arabic";
import { numberText, parseNumber } from "@/lib/numbers";
import { bestBasket, type BasketLine } from "@/lib/search/basket";
import { playCue } from "@/lib/sound";
import { useVoice } from "@/lib/voice/useVoice";
import { Icon } from "@/components/shell/icons";
import { Picker, pickIndex, type PickOption } from "@/components/ui/Picker";
import { btn, inputClass } from "@/components/ui/styles";
import { MicToggle, VoiceFailureNote } from "@/components/voice/SearchBox";

export interface InvoiceItem extends PickOption {
  /** السعر المقترح: سعر البيع، أو آخر سعر شراء. */
  price: string;
  onHand: number;
  trackSerial: boolean;
  serials: readonly string[];
}
export interface InvoiceTax {
  id: string;
  name: string;
  rate: string;
  priceIncludesTax: boolean;
}
export interface InitialLine {
  variantId: string;
  quantity: string;
  unitPrice: string;
  discount: string;
  taxRuleId: string;
}

interface Row {
  key: number;
  item: string;
  qty: string;
  price: string;
  /** السعر وضعناه نحن: يتغير بتغير الصنف. ما كتبه المستخدم لا يُمس. */
  suggested: boolean;
  discount: string;
  tax: string;
  serial: string;
}

const plain = (s: string) => (s && Number(s) ? String(Number(s)) : "");
const money = (s: string, d: number) => new Intl.NumberFormat("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }).format(Number(s));

export function InvoiceLines({
  items,
  taxes,
  mode,
  decimals,
  currency,
  initial,
  initialDiscount = "",
}: {
  items: readonly InvoiceItem[];
  taxes: readonly InvoiceTax[];
  mode: "sale" | "purchase" | "quote";
  decimals: number;
  currency: string;
  initial?: readonly InitialLine[];
  initialDiscount?: string;
}) {
  const blank = (key: number): Row => ({ key, item: "", qty: "", price: "", suggested: true, discount: "", tax: "", serial: "" });
  const [rows, setRows] = useState<Row[]>(() => {
    const given = (initial ?? []).map((l, i): Row => ({ key: i, item: l.variantId, qty: plain(l.quantity), price: String(Number(l.unitPrice)), suggested: false, discount: plain(l.discount), tax: l.taxRuleId, serial: "" }));
    return [...given, blank(given.length)];
  });
  const [discount, setDiscount] = useState(plain(initialDiscount));
  const [unsure, setUnsure] = useState<BasketLine<InvoiceItem>[]>([]);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const byId = new Map(items.map((i) => [i.value, i]));
  const anySerial = items.some((i) => i.trackSerial) && mode !== "quote";

  const patch = (key: number, p: Partial<Row>) => setRows((list) => list.map((r) => (r.key === key ? { ...r, ...p } : r)));

  /** يضع الصنف في سطره بسعره، ويفتح سطراً فارغاً بعده إن كان الأخير. */
  function pick(key: number, item: InvoiceItem | null) {
    setRows((list) => {
      const next = list.map((r) =>
        r.key !== key ? r : item ? { ...r, item: item.value, qty: r.qty || "1", price: r.suggested || !r.price ? plain(item.price) : r.price, suggested: r.suggested || !r.price, serial: "" } : blank(key),
      );
      return item && next.at(-1)?.item ? [...next, blank(Math.max(...next.map((r) => r.key)) + 1)] : next;
    });
  }

  function add(lines: readonly { item: InvoiceItem; quantity: number }[]) {
    setRows((list) => {
      const kept = list.filter((r) => r.item || r.qty || r.price);
      let key = Math.max(-1, ...list.map((r) => r.key)) + 1;
      const fresh = lines.map(({ item, quantity }): Row => ({ ...blank(key++), item: item.value, qty: String(quantity), price: plain(item.price) }));
      return [...kept, ...fresh, blank(key)];
    });
  }

  const voice = useVoice({
    onHeard: ({ alternatives }) => {
      const { text, basket } = bestBasket(alternatives, pickIndex(items));
      const sure = basket.lines.filter((l) => l.sure);
      const maybe = basket.lines.filter((l) => !l.sure);
      if (sure.length) add(sure);
      setUnsure(maybe);
      playCue(basket.lines.length ? "scan" : "error");
      setNote(
        !basket.lines.length
          ? { ok: false, text: `لم أعرف صنفاً في «${text}»` }
          : { ok: !basket.unknown.length, text: [sure.length ? `أُضيف ${count(sure.length, "line")}` : "", basket.unknown.length ? `ولم أعرف: ${basket.unknown.join("، ")}` : ""].filter(Boolean).join("، ") },
      );
    },
  });

  const totals = draftTotals(
    rows.map((r) => {
      const t = taxes.find((x) => x.id === r.tax);
      return { quantity: r.item ? numberText(r.qty) : "", unitPrice: numberText(r.price), discount: numberText(r.discount), taxRate: t?.rate, priceIncludesTax: t?.priceIncludesTax };
    }),
    numberText(discount),
    decimals,
  );
  const filled = rows.filter((r) => r.item).length;
  const small = `${inputClass} ltr-value`;
  const cap = "mb-1 block text-xs text-ink-500";

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink-900">الأصناف</h3>
        <span className="flex items-center gap-1 text-xs text-ink-500">
          {voice.state !== "idle" ? voice.interim || "تكلّم الآن…" : "أضف عدة أصناف بجملة واحدة"}
          <MicToggle voice={voice} label="أضف الأصناف بالصوت" className="h-9 min-w-9 rounded-xl px-2" />
        </span>
      </div>
      <VoiceFailureNote voice={voice} />
      {note?.text ? (
        <p role="status" className={`feedback-in rounded-xl px-3 py-2 text-sm ${note.ok ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}`}>
          {note.text}
        </p>
      ) : null}
      {unsure.map((l) => (
        <div key={l.heard} className="feedback-in space-y-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          <p>أي «{l.heard}» تقصد؟</p>
          <div className="flex flex-wrap gap-1.5">
            {l.alternatives.map((a) => (
              <button
                key={a.value}
                type="button"
                onClick={() => {
                  add([{ item: a, quantity: l.quantity }]);
                  setUnsure((u) => u.filter((x) => x !== l));
                }}
                className="min-h-9 rounded-lg bg-paper px-3 text-ink-900 ring-1 ring-ink-900/10 hover:ring-brand-500/50"
              >
                {a.label}
              </button>
            ))}
            <button type="button" onClick={() => setUnsure((u) => u.filter((x) => x !== l))} className="min-h-9 px-2 text-xs underline underline-offset-4">
              لا شيء منها
            </button>
          </div>
        </div>
      ))}

      <ol className="space-y-2">
        {rows.map((r, i) => {
          const item = byId.get(r.item);
          const wanted = parseNumber(r.qty) ?? 0;
          const short = mode === "sale" && item && wanted > item.onHand;
          return (
            <li key={r.key} className="rounded-2xl bg-canvas/50 p-3 ring-1 ring-ink-900/5">
              <div className="flex items-start gap-1.5">
                <Picker
                  name="variantId"
                  options={items}
                  native={0}
                  value={r.item}
                  label={`الصنف ${i + 1}`}
                  placeholder="اكتب الصنف أو قله أو امسح باركوده"
                  onChange={(v) => pick(r.key, byId.get(v) ?? null)}
                  className="min-w-0 flex-1"
                />
                <button
                  type="button"
                  aria-label={`حذف السطر ${i + 1}`}
                  disabled={rows.length === 1}
                  onClick={() => setRows((list) => (list.length > 1 ? list.filter((x) => x.key !== r.key) : list))}
                  className="flex size-10 shrink-0 items-center justify-center rounded-xl text-ink-400 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-30"
                >
                  <Icon name="x" className="size-4" />
                </button>
              </div>
              {/* السطر الفارغ يبقى سطراً واحداً: خاناته تظهر حين يُختار صنفه، لكنها تُرسل دائماً ليبقى الترتيب */}
              <div className={r.item || r.qty || r.price ? "mt-2 grid grid-cols-3 gap-2" : "hidden"}>
                <label className="min-w-0">
                  <span className={cap}>الكمية</span>
                  <input name="quantity" inputMode="decimal" autoComplete="off" value={r.qty} onFocus={(e) => e.currentTarget.select()} onChange={(e) => patch(r.key, { qty: e.target.value })} className={small} />
                </label>
                <label className="min-w-0">
                  <span className={cap}>{mode === "purchase" ? "سعر الشراء" : "سعر البيع"}</span>
                  <input name="unitPrice" inputMode="decimal" autoComplete="off" required={Boolean(r.item)} value={r.price} onFocus={(e) => e.currentTarget.select()} onChange={(e) => patch(r.key, { price: e.target.value, suggested: false })} className={small} />
                </label>
                <label className="min-w-0">
                  <span className={cap}>خصم السطر</span>
                  <input name="lineDiscount" inputMode="decimal" autoComplete="off" placeholder="0" value={r.discount} onChange={(e) => patch(r.key, { discount: e.target.value })} className={small} />
                </label>
                {taxes.length ? (
                  <label className="col-span-2 min-w-0">
                    <span className={cap}>الضريبة</span>
                    <select name="taxRuleId" value={r.tax} onChange={(e) => patch(r.key, { tax: e.target.value })} className={inputClass}>
                      <option value="">بلا</option>
                      {taxes.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {anySerial ? (
                  item?.trackSerial ? (
                    <label className="col-span-2 min-w-0">
                      <span className={cap}>الرقم التسلسلي</span>
                      {mode === "sale" && item.serials.length ? (
                        <select name="serialNumber" required value={r.serial} onChange={(e) => patch(r.key, { serial: e.target.value })} className={small}>
                          <option value="">اختر القطعة</option>
                          {item.serials.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input name="serialNumber" required autoComplete="off" value={r.serial} onChange={(e) => patch(r.key, { serial: e.target.value })} className={small} />
                      )}
                    </label>
                  ) : (
                    <input type="hidden" name="serialNumber" value="" />
                  )
                ) : null}
                <p className="col-span-3 flex items-baseline justify-between gap-3 text-sm">
                  <span className="text-xs text-amber-700">{short ? (item.onHand > 0 ? `المتوفر ${item.onHand} فقط` : "نفد من المخزون") : ""}</span>
                  <span className="ltr-value font-semibold tabular-nums text-ink-900">{totals.lines[i] ? money(totals.lines[i]!, decimals) : "—"}</span>
                </p>
              </div>
            </li>
          );
        })}
      </ol>
      <button type="button" onClick={() => setRows((list) => [...list, blank(Math.max(...list.map((r) => r.key)) + 1)])} className={btn("ghost", "sm")}>
        <Icon name="plus" className="size-4" />
        سطر آخر
      </button>

      <div className="space-y-2 rounded-2xl bg-canvas/50 p-3 text-sm ring-1 ring-ink-900/5">
        <label className="flex items-center justify-between gap-3">
          <span className="text-ink-700">{mode === "quote" ? "خصم على العرض" : "خصم على الفاتورة"}</span>
          <input name="discount" inputMode="decimal" autoComplete="off" placeholder="0" value={discount} onChange={(e) => setDiscount(e.target.value)} className={`${inputClass} ltr-value !w-36`} />
        </label>
        {Number(totals.discount) > 0 || Number(totals.tax) > 0 ? (
          <>
            <Sum label="المجموع" value={money(totals.gross, decimals)} />
            {Number(totals.discount) > 0 ? <Sum label="الخصم" value={`-${money(totals.discount, decimals)}`} /> : null}
            {Number(totals.tax) > 0 ? <Sum label="الضريبة" value={money(totals.tax, decimals)} /> : null}
          </>
        ) : null}
        <p className="flex items-baseline justify-between gap-3 border-t border-ink-900/10 pt-2" aria-live="polite">
          <span className="font-semibold text-ink-900">{filled ? `الإجمالي (${count(filled, "item")})` : "الإجمالي"}</span>
          <span className="text-xl font-bold tabular-nums text-ink-900">
            <span className="ltr-value">{money(totals.total, decimals)}</span> <span className="text-xs font-normal text-ink-500">{currency}</span>
          </span>
        </p>
        {totals.overDiscounted ? <p className="text-xs text-rose-700">الخصم أكبر من المجموع.</p> : null}
      </div>
    </div>
  );
}

function Sum({ label, value }: { label: string; value: string }) {
  return (
    <p className="flex items-baseline justify-between gap-3 text-ink-600">
      <span>{label}</span>
      <span className="ltr-value tabular-nums">{value}</span>
    </p>
  );
}
