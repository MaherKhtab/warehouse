"use client";
// نقطة البيع: بحث فوري بالاسم أو الباركود (القارئ يكتب ثم Enter)، إضافة بالصوت («تنين طقم كاسات»)،
// سلة بكميات وأسعار قابلة للتعديل، الباقي للزبون، والدفع نقداً أو آجلاً. الترحيل فاتورة بيع عادية.
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { interpretVoice, normalizeArabic } from "@/lib/voice/interpret";
import { speak } from "@/lib/voice/speak";
import { playCue } from "@/lib/sound";
import { posSaleAction } from "@/server/actions/accounting";
import { FormStatus } from "@/components/ui/form";
import { useFormAction } from "@/components/ui/use-form-action";
import { btn, inputClass } from "@/components/ui/styles";
import { VoiceInput } from "@/components/voice/VoiceInput";
import type { PosItem } from "@/core/services/accounting/pos";

interface Line {
  /** مفتاح السطر: الصنف، أو الصنف+الرقم التسلسلي. */
  key: string;
  id: string;
  serial?: string;
  qty: number;
  price: number;
}

const fmt = (n: number, d: number) => new Intl.NumberFormat("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);

export function PosTerminal({
  items,
  customers,
  cashAccounts,
  locations,
  defaultLocationId,
  currency,
  decimals,
  usdRate,
}: {
  items: readonly PosItem[];
  customers: readonly { id: string; name: string }[];
  cashAccounts: readonly { id: string; name: string }[];
  locations: readonly { id: string; label: string }[];
  defaultLocationId: string;
  currency: string;
  decimals: number;
  usdRate: number | null;
}) {
  const [cart, setCart] = useState<Line[]>([]);
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<"cash" | "credit">("cash");
  const [partyId, setPartyId] = useState("");
  const [discount, setDiscount] = useState("");
  const [paid, setPaid] = useState("");
  const [idem, setIdem] = useState(() => `pos:${crypto.randomUUID()}`);
  const searchRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const { state, pending, onSubmit } = useFormAction(posSaleAction);

  const results = useMemo(() => {
    const q = normalizeArabic(query);
    if (!q) return items.slice(0, 24);
    return items.filter((i) => normalizeArabic(`${i.fullName} ${i.sku} ${i.barcode ?? ""}`).includes(q)).slice(0, 24);
  }, [items, query]);

  function add(id: string, qty = 1) {
    const item = byId.get(id);
    if (!item) return;
    setCart((c) => {
      if (item.trackSerial) {
        // القطعة التسلسلية سطر لكل رقم: أول رقم متوفر لم يُضَف بعد
        const used = new Set(c.filter((l) => l.id === id).map((l) => l.serial));
        const serial = item.serials.find((s) => !used.has(s));
        return serial ? [...c, { key: `${id}:${serial}`, id, serial, qty: 1, price: Number(item.price) }] : c;
      }
      const found = c.find((l) => l.id === id);
      if (found) return c.map((l) => (l.id === id ? { ...l, qty: l.qty + qty } : l));
      return [...c, { key: id, id, qty, price: Number(item.price) }];
    });
    playCue("scan");
  }

  // قارئ الباركود: نص ثم Enter — مطابقة تامة للباركود أو الرمز، وإلا أول نتيجة
  function onSearchKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const q = query.trim().toLowerCase();
    const exact = items.find((i) => i.barcode?.toLowerCase() === q || i.sku.toLowerCase() === q);
    const pick = exact ?? (results.length === 1 ? results[0] : undefined);
    if (pick) {
      add(pick.id);
      setQuery("");
    }
  }

  // اختصار F2 للبحث
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const voiceItems = useMemo(() => items.map((i) => ({ id: i.id, sku: i.sku, label: i.fullName })), [items]);
  const understand = (t: string) => interpretVoice(t, { variants: voiceItems, locations: [] });

  const subtotal = cart.reduce((s, l) => s + l.qty * l.price, 0);
  const disc = Math.min(Number(discount) || 0, subtotal);
  const total = subtotal - disc;
  const paidNum = Number(paid) || 0;
  const change = mode === "cash" && paidNum > 0 ? paidNum - total : 0;

  useEffect(() => {
    if (state.status === "error") playCue("error");
  }, [state]);

  return (
    <form
      onSubmit={(e) => {
        onSubmit(e);
        setIdem(`pos:${crypto.randomUUID()}`);
      }}
      className="grid gap-5 lg:grid-cols-[1fr_24rem] [&>*]:min-w-0"
    >
      <input type="hidden" name="idempotencyKey" value={idem} />
      <input type="hidden" name="paymentMode" value={mode} />
      <input type="hidden" name="discount" value={disc ? String(disc) : ""} />
      {cart.map((l) => (
        <span key={l.key} className="hidden">
          <input type="hidden" name="variantId" value={l.id} />
          <input type="hidden" name="quantity" value={String(l.qty)} />
          <input type="hidden" name="unitPrice" value={String(l.price)} />
          <input type="hidden" name="serialNumber" value={l.serial ?? ""} />
        </span>
      ))}

      <section className="space-y-4" aria-label="الأصناف">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onSearchKey}
              autoFocus
              placeholder="ابحث بالاسم أو امسح الباركود… (F2)"
              aria-label="بحث عن صنف أو باركود"
              className={`${inputClass} h-12 ps-4 text-base`}
            />
          </div>
        </div>
        <VoiceInput
          label="أضف بالصوت"
          hint="قل مثلاً: «تنين طقم كاسات» أو «خمسة صحون كبيرة»"
          describe={(t) => {
            const intent = understand(t);
            return intent.variant ? (
              <span>
                إضافة <b className="ltr-value">{intent.quantity ?? 1}</b> × {byId.get(intent.variant.id)?.fullName}
              </span>
            ) : null;
          }}
          onConfirm={(t) => {
            const intent = understand(t);
            if (intent.variant) add(intent.variant.id, intent.quantity ?? 1);
          }}
        />

        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
          {results.map((i) => {
            const stock = Number(i.onHand);
            return (
              <li key={i.id}>
                <button
                  type="button"
                  onClick={() => add(i.id)}
                  className="group flex h-full w-full flex-col items-start gap-1 rounded-2xl bg-white p-3 text-start shadow-card ring-1 ring-ink-900/[0.05] transition duration-200 hover:-translate-y-0.5 hover:ring-brand-500/40 active:scale-[0.98]"
                >
                  <span className="line-clamp-2 text-sm font-semibold text-ink-900">{i.fullName}</span>
                  <span className="ltr-value text-[11px] text-ink-400">{i.sku}</span>
                  <span className="mt-auto flex w-full items-end justify-between gap-2 pt-1">
                    <span className="ltr-value text-base font-bold text-brand-700">{fmt(Number(i.price), decimals)}</span>
                    <span className={`text-[11px] ${stock <= 0 ? "text-rose-600" : "text-ink-500"}`}>
                      {stock <= 0 ? "نفد" : `${Number(stock)} ${i.unit}`}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {results.length === 0 ? <p className="py-6 text-center text-sm text-ink-500">لا صنف يطابق «{query}».</p> : null}
      </section>

      <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start" aria-label="السلة">
        <div className="rounded-3xl bg-white p-4 shadow-card ring-1 ring-ink-900/[0.05]">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold text-ink-900">السلة</h2>
            {cart.length ? (
              <button type="button" onClick={() => setCart([])} className="text-xs text-ink-500 hover:text-rose-700">
                تفريغ
              </button>
            ) : null}
          </div>
          {cart.length === 0 ? (
            <p className="py-8 text-center text-sm text-ink-400">اضغط صنفاً أو امسح باركوده لإضافته.</p>
          ) : (
            <ul className="max-h-[22rem] space-y-2 overflow-y-auto">
              {cart.map((l) => {
                const item = byId.get(l.id)!;
                return (
                  <li key={l.key} className="pop-in rounded-2xl bg-canvas p-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-medium text-ink-900">{item.fullName}</span>
                      <button type="button" aria-label={`حذف ${item.fullName}`} onClick={() => setCart((c) => c.filter((x) => x.key !== l.key))} className="text-ink-400 hover:text-rose-700">
                        ×
                      </button>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      {l.serial ? (
                        <select
                          aria-label="الرقم التسلسلي"
                          value={l.serial}
                          onChange={(e) => setCart((c) => (c.some((x) => x.id === l.id && x.serial === e.target.value) ? c : c.map((x) => (x.key === l.key ? { ...x, serial: e.target.value, key: `${x.id}:${e.target.value}` } : x))))}
                          className="ltr-value min-w-0 rounded-xl bg-white px-2 py-1 text-xs ring-1 ring-ink-900/10"
                        >
                          {item.serials.map((sn) => (
                            <option key={sn} value={sn}>
                              {sn}
                            </option>
                          ))}
                        </select>
                      ) : (
                      <div className="flex items-center rounded-xl bg-white ring-1 ring-ink-900/10">
                        <button type="button" aria-label="إنقاص" onClick={() => setCart((c) => c.map((x) => (x.key === l.key ? { ...x, qty: Math.max(item.allowFractional ? 0.25 : 1, x.qty - 1) } : x)))} className="px-2.5 py-1 text-lg leading-none">
                          −
                        </button>
                        <input
                          value={l.qty}
                          onChange={(e) => setCart((c) => c.map((x) => (x.key === l.key ? { ...x, qty: Math.max(0, Number(e.target.value) || 0) } : x)))}
                          inputMode="decimal"
                          aria-label="الكمية"
                          className="ltr-value w-12 bg-transparent text-center text-sm font-semibold outline-none"
                        />
                        <button type="button" aria-label="زيادة" onClick={() => setCart((c) => c.map((x) => (x.key === l.key ? { ...x, qty: x.qty + 1 } : x)))} className="px-2.5 py-1 text-lg leading-none">
                          +
                        </button>
                      </div>
                      )}
                      <span className="text-xs text-ink-400">×</span>
                      <input
                        value={l.price}
                        onChange={(e) => setCart((c) => c.map((x) => (x.key === l.key ? { ...x, price: Math.max(0, Number(e.target.value) || 0) } : x)))}
                        inputMode="decimal"
                        aria-label="السعر"
                        className="ltr-value w-24 rounded-xl bg-white px-2 py-1 text-sm ring-1 ring-ink-900/10"
                      />
                      <span className="ltr-value ms-auto text-sm font-semibold">{fmt(l.qty * l.price, decimals)}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="space-y-3 rounded-3xl bg-ink-950 p-4 text-white shadow-card">
          <div className="flex items-end justify-between">
            <span className="text-sm text-white/60">الإجمالي</span>
            <button type="button" onClick={() => speak(`المجموع ${Math.round(total)} ${currency === "SYP" ? "ليرة" : currency}`)} className="text-start" aria-label="قراءة المجموع صوتياً">
              <span className="ltr-value block text-3xl font-bold tabular-nums">{fmt(total, decimals)}</span>
              <span className="block text-end text-xs text-white/50">
                {currency}
                {usdRate ? ` · ≈ $${fmt(total / usdRate, 2)}` : ""}
              </span>
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {(["cash", "credit"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                aria-pressed={mode === m}
                className={`rounded-xl py-2 text-sm font-medium transition ${mode === m ? "bg-brand-500 text-white" : "bg-white/10 text-white/70 hover:bg-white/15"}`}
              >
                {m === "cash" ? "نقدي" : "آجل (على الحساب)"}
              </button>
            ))}
          </div>
          <label className="block text-xs text-white/60">
            {mode === "credit" ? "العميل (إلزامي)" : "العميل (اختياري)"}
            <select name="partyId" value={partyId} onChange={(e) => setPartyId(e.target.value)} required={mode === "credit"} className="mt-1 w-full rounded-xl bg-white/10 px-3 py-2 text-sm text-white">
              <option value="">زبون نقدي</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id} className="text-ink-900">
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs text-white/60">
              الصندوق
              <select name="cashAccountId" defaultValue={cashAccounts[0]?.id} className="mt-1 w-full rounded-xl bg-white/10 px-3 py-2 text-sm text-white">
                {cashAccounts.map((a) => (
                  <option key={a.id} value={a.id} className="text-ink-900">
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs text-white/60">
              يخرج من
              <select
                name="locationId"
                defaultValue={defaultLocationId}
                onChange={(e) => router.replace(`/accounting/pos?loc=${e.target.value}`)}
                className="mt-1 w-full rounded-xl bg-white/10 px-3 py-2 text-sm text-white"
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id} className="text-ink-900">
                    {l.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs text-white/60">
              خصم
              <input value={discount} onChange={(e) => setDiscount(e.target.value)} inputMode="decimal" placeholder="0" className="ltr-value mt-1 w-full rounded-xl bg-white/10 px-3 py-2 text-sm text-white" />
            </label>
            {mode === "cash" ? (
              <label className="block text-xs text-white/60">
                المدفوع
                <input value={paid} onChange={(e) => setPaid(e.target.value)} inputMode="decimal" placeholder={fmt(total, decimals)} className="ltr-value mt-1 w-full rounded-xl bg-white/10 px-3 py-2 text-sm text-white" />
              </label>
            ) : null}
          </div>
          {mode === "cash" && paidNum > 0 ? (
            <p className={`flex justify-between rounded-xl px-3 py-2 text-sm ${change >= 0 ? "bg-emerald-500/15 text-emerald-200" : "bg-rose-500/20 text-rose-200"}`}>
              <span>{change >= 0 ? "الباقي للزبون" : "ناقص"}</span>
              <span className="ltr-value font-bold">{fmt(Math.abs(change), decimals)}</span>
            </p>
          ) : null}
          <div className="[&_*]:text-white">
            <FormStatus state={state} />
          </div>
          <button type="submit" disabled={pending || cart.length === 0 || total <= 0} className={`${btn("primary", "md")} w-full justify-center py-3 text-base disabled:opacity-40`}>
            {pending ? "جارٍ الترحيل…" : `إتمام البيع · ${fmt(total, decimals)}`}
          </button>
        </div>
      </aside>
    </form>
  );
}
