"use client";
// نقطة البيع: بحث فوري بالاسم أو الباركود (القارئ يكتب ثم Enter)، وسلة كاملة بجملة واحدة («تنين طقم كاسات وتلات صحون»)،
// وسلة بكميات وأسعار قابلة للتعديل، والباقي للزبون، والدفع نقداً أو آجلاً.
// البيع يُحفظ على الجهاز أولاً ثم يُرحَّل فاتورة (طابور outbox بمفتاح ثابت): اتصال ضعيف لا يوقف الكاشير، ولا بيع يضيع أو يتكرر.
import Link from "next/link";
import { ALHADI, DESKTOP } from "@/core/edition";
import type { PartSection } from "@/core/parts-sections";
import { useRouter } from "next/navigation";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { invoiceMessage, whatsappLink } from "@/core/accounting/whatsapp";
import type { PosItem } from "@/core/services/accounting/pos";
import { count } from "@/lib/arabic";
import { DEFAULT_TZ } from "@/lib/format";
import { fixKeyboardLayout, parseNumber } from "@/lib/numbers";
import { useOutbox } from "@/lib/offline/outbox-client";
import { OutboxStorageError } from "@/lib/offline/outbox-store";
import type { FreshItem, OutboxEntry, OutboxReceipt, SalePayload } from "@/lib/offline/types";
import { bestBasket, posCommand, type BasketLine } from "@/lib/search/basket";
import { SearchIndex } from "@/lib/search/engine";
import { playCue } from "@/lib/sound";
import type { Heard } from "@/lib/voice/recognizer";
import { isSpeaking, speak } from "@/lib/voice/speak";
import { useVoice } from "@/lib/voice/useVoice";
import { Icon } from "@/components/shell/icons";
import { FactsLine } from "@/components/ui/FactsLine";
import { NumberInput } from "@/components/ui/NumberInput";
import { btn } from "@/components/ui/styles";
import { MicToggle, VoiceFailureNote } from "@/components/voice/SearchBox";
import type { PriceFx } from "@/core/usd-pricing";
import { SectionChips } from "./PartFields";
import { QuickItem } from "./QuickItem";
import { WhatsAppLink } from "./shared";

interface Line {
  /** مفتاح السطر: الصنف، أو الصنف+الرقم التسلسلي. */
  key: string;
  id: string;
  serial?: string;
  qty: number;
  price: number;
  /** صنف كُتب اسمه وسعره الآن: يحفظه الخادم مع البيع. */
  fresh?: FreshItem;
}

const NO_ITEM = { name: "", barcode: "", tick: 0 };
const freshKey = (name: string) => `new:${name.replace(/\s+/g, " ").trim().toLowerCase()}`;

type Outcome = { tone: "ok" | "queued" | "error"; text: string; receipt?: OutboxReceipt; message?: string; key?: string };

const fmt = (n: number, d: number) => new Intl.NumberFormat("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);
/** مبلغ يُقرأ: بلا أصفار عشرية زائدة. */
const said = (n: number) => String(Math.round(n * 100) / 100);
/** أقصى انتظار لرد الخادم قبل أن يكمل البيع في الخلفية. */
const PATIENCE_MS = 6000;
const SHOWN = 24;

/** مفتاح جديد لكل رسالة، ليعاد تشغيل ومضتها. */
const stamp = () => Date.now();
const localDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: DEFAULT_TZ }).format(new Date());

export function PosTerminal({
  items,
  customers,
  cashAccounts,
  locations,
  defaultLocationId,
  currency,
  currencyWord,
  decimals,
  usdRate,
  fx,
  userId,
  tenantId,
  storeName,
}: {
  items: readonly PosItem[];
  customers: readonly { id: string; name: string; phone: string | null }[];
  cashAccounts: readonly { id: string; name: string }[];
  locations: readonly { id: string; label: string }[];
  /** فارغ = متجر جديد بلا مكان بعد: يُنشئه أول بيع. */
  defaultLocationId: string;
  currency: string;
  /** اسم العملة كما يُنطق. */
  currencyWord: string;
  decimals: number;
  usdRate: number | null;
  /** خانات السعر بالدولار للصنف الجديد. null = المتجر يبيع بالدولار أصلاً. */
  fx: PriceFx | null;
  userId: string;
  tenantId: string;
  storeName: string;
}) {
  const router = useRouter();
  const { snapshot: queue, manager } = useOutbox(userId, tenantId);
  const [part, setPart] = useState<PartSection | null>(null);
  const [cart, setCart] = useState<Line[]>([]);
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<"cash" | "credit">("cash");
  const [partyId, setPartyId] = useState("");
  const [cashId, setCashId] = useState(cashAccounts[0]?.id ?? "");
  const [discount, setDiscount] = useState("");
  const [paid, setPaid] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [hint, setHint] = useState<{ ok: boolean; text: string; tick: number } | null>(null);
  const [choices, setChoices] = useState<BasketLine<PosItem>[]>([]);
  const [askPay, setAskPay] = useState(false);
  // نموذج «صنف جديد»: يُفتح بما كُتب أو مُسح ولم يُعرف، ومفتوح وحده في متجر بلا أصناف
  const [asked, setAsked] = useState<{ name: string; barcode: string; tick: number } | null>(null);
  const quick = asked ?? (items.length ? null : NO_ITEM);
  const searchRef = useRef<HTMLInputElement>(null);
  const cartRef = useRef<HTMLElement>(null);
  const partyRef = useRef<HTMLSelectElement>(null);
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const index = useMemo(() => new SearchIndex(items, (i) => ({ name: i.fullName, codes: [i.sku, i.barcode, ...(i.facts?.codes ?? [])], extra: [i.facts?.words] })), [items]);

  // ما بيع على هذا الجهاز ولم يصل الخادم بعد يُطرح من المتوفر المعروض
  const waiting = useMemo(() => queue.entries.filter((e) => e.payload.kind === "sale" && e.status !== "synced" && !e.dismissed), [queue.entries]);
  const reserved = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of waiting) if (e.payload.kind === "sale" && e.status !== "failed") for (const l of e.payload.lines) if (l.variantId) m.set(l.variantId, (m.get(l.variantId) ?? 0) + Number(l.quantity));
    return m;
  }, [waiting]);
  const stockOf = (i: PosItem) => Number(i.onHand) - (reserved.get(i.id) ?? 0);

  const q = useDeferredValue(query);
  const results = useMemo(() => {
    const inPart = (i: PosItem) => part === null || Boolean(i.facts?.line.includes(part));
    return (q.trim() ? index.search(q, part ? items.length : SHOWN).map((h) => h.item) : items).filter(inPart).slice(0, SHOWN);
  }, [index, items, q, part]);

  const subtotal = cart.reduce((s, l) => s + l.qty * l.price, 0);
  const wantedDiscount = parseNumber(discount) ?? 0;
  const disc = Math.min(Math.max(wantedDiscount, 0), subtotal);
  const total = subtotal - disc;
  const paidNum = parseNumber(paid) ?? 0;
  const change = mode === "cash" && paidNum > 0 ? paidNum - total : 0;

  const tell = (ok: boolean, text: string) => {
    playCue(ok ? "scan" : "error");
    setHint({ ok, text, tick: stamp() });
  };

  /** يضيف صنفاً إلى السلة. يعيد false إن كان تسلسلياً ونفدت قطعه غير المضافة. */
  function add(id: string, qty = 1): boolean {
    const item = byId.get(id);
    if (!item) return false;
    setOutcome(null);
    if (item.trackSerial) {
      // القطعة التسلسلية سطر لكل رقم: أول رقم متوفر لم يُضَف بعد
      const used = new Set(cart.filter((l) => l.id === id).map((l) => l.serial));
      const free = item.serials.filter((s) => !used.has(s)).slice(0, Math.max(1, Math.round(qty)));
      if (!free.length) {
        tell(false, item.serials.length ? `كل قطع «${item.fullName}» المتوفرة صارت في السلة` : `لا قطع متوفرة من «${item.fullName}» في هذا المكان`);
        return false;
      }
      setCart((c) => [...c, ...free.map((serial) => ({ key: `${id}:${serial}`, id, serial, qty: 1, price: Number(item.price) }))]);
    } else {
      setCart((c) => (c.some((l) => l.id === id) ? c.map((l) => (l.id === id ? { ...l, qty: l.qty + qty } : l)) : [...c, { key: id, id, qty, price: Number(item.price) }]));
    }
    playCue("scan");
    return true;
  }

  const nameOf = (l: Line) => l.fresh?.name ?? byId.get(l.id)?.fullName ?? "";
  const openQuick = (typed: string) => {
    const code = fixKeyboardLayout(typed) ?? typed;
    const isCode = /^\d{6,}$/.test(code);
    setAsked({ name: isCode ? "" : typed, barcode: isCode ? code : "", tick: stamp() });
  };
  /** يضيف صنفاً كُتب اسمه وسعره. إن كان محفوظاً بالاسم نفسه يُستعمل هو بالسعر المكتوب. */
  function addFresh(item: FreshItem, price: number) {
    const known = items.find((i) => freshKey(i.fullName) === freshKey(item.name) && !i.trackSerial);
    const key = known?.id ?? freshKey(item.name);
    setOutcome(null);
    setCart((c) => (c.some((l) => l.key === key) ? c.map((l) => (l.key === key ? { ...l, qty: l.qty + 1, price } : l)) : [...c, { key, id: known?.id ?? key, qty: 1, price, fresh: known ? undefined : item }]));
    tell(true, `أُضيف: ${item.name}`);
    setQuery("");
    setAsked(items.length ? null : { ...NO_ITEM, tick: stamp() });
  }

  // قارئ الباركود: نص ثم Enter — مطابقة تامة للباركود أو الرمز (ولو كانت لوحة المفاتيح عربية)، وإلا النتيجة الوحيدة
  function onSearchKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape" && query) {
      setQuery("");
      return;
    }
    if (e.key !== "Enter") return;
    e.preventDefault();
    const typed = query.trim();
    if (!typed) return;
    const hits = index.search(typed, SHOWN);
    const pick = hits[0] && (hits[0].exact || hits.length === 1) ? hits[0].item : undefined;
    if (pick) {
      if (add(pick.id)) setHint({ ok: true, text: `أُضيف: ${pick.fullName}`, tick: stamp() });
      setQuery("");
    } else if (hits.length) tell(true, "أكثر من صنف مطابق: اختر من القائمة");
    else {
      tell(true, "صنف جديد: اكتب سعره وبِعه، ويُحفظ وحده");
      openQuick(typed);
    }
  }

  // ── الصوت: يبقى يستمع جملة بعد جملة حتى يوقفه الكاشير ──
  function heard(h: Heard) {
    const command = h.alternatives.map(posCommand).find((c) => c !== null) ?? null;
    if (askPay && h.alternatives.some((a) => /^(نعم|ايوا|ايه|اي|تمام|نفذ|موافق|اوكي|يلا|اكيد)$/.test(a.replace(/[^\u0600-\u06ff\s]/g, "").replace(/[أإ]/g, "ا").trim()))) {
      setAskPay(false);
      void sell();
      return;
    }
    if (command) return obey(command);
    const best = bestBasket(h.alternatives, index);
    const { lines, unknown } = best.basket;
    if (!lines.length) {
      setQuery(best.text);
      tell(false, `لم أعرف «${best.text}»`);
      speak("ما عرفت هذا الصنف");
      return;
    }
    const added = lines.filter((l) => l.sure && add(l.item.id, l.quantity));
    const unsure = lines.filter((l) => !l.sure);
    setChoices(unsure);
    const parts = [
      added.length ? `أضفت ${added.map((l) => `${l.quantity === 1 ? "" : `${l.quantity} `}${l.item.fullName}`).join("، و")}` : "",
      unsure.length ? `أي ${unsure[0]!.heard}؟` : "",
      unknown.length ? `ولم أعرف ${unknown.join("، ")}` : "",
    ].filter(Boolean);
    setHint({ ok: added.length > 0 && !unknown.length, text: parts.join(". "), tick: stamp() });
    speak(parts.join(". "));
  }

  function obey(c: NonNullable<ReturnType<typeof posCommand>>) {
    if (c.type === "clear") {
      setCart([]);
      setChoices([]);
      tell(true, "أُفرغت السلة");
    } else if (c.type === "undo") {
      setCart((x) => x.slice(0, -1));
      tell(true, "حُذف آخر صنف");
    } else if (c.type === "mode") {
      setMode(c.mode);
      tell(true, c.mode === "cash" ? "دفع نقدي" : "على الحساب: اختر العميل");
    } else if (c.type === "discount") {
      setDiscount(String(c.amount));
      tell(true, `خصم ${fmt(c.amount, 0)}`);
    } else if (c.type === "total") speak(`المجموع ${said(total)} ${currencyWord}`);
    else if (!cart.length) tell(false, "السلة فارغة");
    else if (mode === "credit" && !partyId) {
      tell(false, "اختر العميل أولاً");
      partyRef.current?.focus();
    } else {
      setAskPay(true);
      cartRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
      speak(`المجموع ${said(total)} ${currencyWord}. أتمم البيع؟`);
    }
  }
  const voice = useVoice({ onHeard: heard, handsFree: true, pause: isSpeaking });
  const listening = voice.state !== "idle";

  // ── البيع ──
  async function sell() {
    if (busy || cart.length === 0 || total <= 0) return;
    if (mode === "credit" && !partyId) {
      setOutcome({ tone: "error", text: "اختر العميل: البيع الآجل يُقيَّد على حسابه." });
      partyRef.current?.focus();
      return;
    }
    setBusy(true);
    setOutcome(null);
    setAskPay(false);
    const customer = customers.find((c) => c.id === partyId);
    const payload: SalePayload = {
      kind: "sale",
      paymentMode: mode,
      locationId: defaultLocationId,
      cashAccountId: cashId || undefined,
      partyId: partyId || undefined,
      discount: disc ? String(disc) : undefined,
      soldOn: localDay(),
      lines: cart.map((l) => ({ variantId: l.fresh ? "" : l.id, fresh: l.fresh, quantity: String(l.qty), unitPrice: String(l.price), serialNumber: l.serial })),
    };
    const summary = {
      kindLabel: mode === "cash" ? "بيع نقدي" : "بيع آجل",
      item: cart.length === 1 ? nameOf(cart[0]!) : count(cart.length, "item"),
      route: customer?.name ?? "زبون نقدي",
      quantity: `${fmt(total, decimals)} ${currency}`,
    };
    const lines = cart.map((l) => ({ label: nameOf(l), quantity: String(l.qty), total: String(l.qty * l.price) }));
    const receiptText = (r: OutboxReceipt) =>
      invoiceMessage({ storeName, currency, decimals }, { number: r.number, date: payload.soldOn, total: r.total, partyName: customer?.name ?? null, openAmount: mode === "credit" ? r.total : undefined, lines });
    try {
      const { entry, direct } = await manager.enqueue(payload, summary, PATIENCE_MS);
      const receipt = entry?.receipt ?? (direct?.status === "synced" ? direct.receipt : undefined);
      if (entry?.status === "synced" || direct?.status === "synced") {
        playCue("success");
        setOutcome({ tone: "ok", text: "تم البيع", receipt, message: receipt && whatsappLink(customer?.phone, receiptText(receipt)) });
        finish();
      } else if (entry && entry.status !== "failed" && entry.lastError?.code === "SUBSCRIPTION_INACTIVE") {
        window.location.reload(); // انتهت المدة: شاشة القفل تشرح، والبيع محفوظ على الجهاز ويُسجَّل بعد التجديد
      } else if (entry && entry.status !== "failed") {
        playCue("queued");
        setOutcome({ tone: "queued", text: "حُفظ البيع على هذا الجهاز، ويُرسل وحده ما إن يجيب الخادم. أكمل عملك.", key: entry.idempotencyKey });
        finish();
      } else {
        // رفض له سبب (رصيد، فترة مقفلة…): السلة تبقى ليصححها
        playCue("error");
        setOutcome({ tone: "error", text: entry?.lastError?.message ?? (direct ? direct.error.message : "تعذر تسجيل البيع") });
        if (entry) await manager.dismiss(entry.idempotencyKey);
      }
    } catch (error) {
      playCue("error");
      setOutcome({ tone: "error", text: error instanceof OutboxStorageError ? error.message : "تعذر حفظ البيع على هذا الجهاز. أعد المحاولة." });
    } finally {
      setBusy(false);
    }
  }

  function finish() {
    setCart([]);
    setChoices([]);
    setAsked(null);
    setHint(null);
    setDiscount("");
    setPaid("");
    setPartyId("");
    setMode("cash");
    if (!window.matchMedia("(pointer: coarse)").matches) searchRef.current?.focus();
  }

  /** بيع رفضه الخادم لاحقاً: يعود إلى السلة ليُصحَّح. */
  async function restore(e: OutboxEntry) {
    if (e.payload.kind !== "sale") return;
    const p = e.payload;
    setCart(p.lines.filter((l) => l.fresh || byId.has(l.variantId)).map((l) => ({ key: l.fresh ? freshKey(l.fresh.name) : l.serialNumber ? `${l.variantId}:${l.serialNumber}` : l.variantId, id: l.fresh ? freshKey(l.fresh.name) : l.variantId, fresh: l.fresh, serial: l.serialNumber, qty: Number(l.quantity), price: Number(l.unitPrice) })));
    setDiscount(p.discount ?? "");
    setMode(p.paymentMode);
    setPartyId(p.partyId ?? "");
    setOutcome({ tone: "error", text: e.lastError?.message ?? "راجع السلة ثم أتمم البيع" });
    await manager.dismiss(e.idempotencyKey);
    cartRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  // وصل بيع كان ينتظر: أرقام اليوم والمتوفر تتحدث من الخادم
  useEffect(() => {
    if (queue.syncedVersion > 0) router.refresh();
  }, [queue.syncedVersion, router]);
  const arrived = outcome?.key ? queue.entries.find((e) => e.idempotencyKey === outcome.key && e.status === "synced") : undefined;

  // F2 للبحث، F9 لإتمام البيع، والقارئ يُسمع أينما كان التركيز
  const sellRef = useRef(sell);
  useEffect(() => {
    sellRef.current = sell;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === "F9") {
        e.preventDefault();
        void sellRef.current();
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && document.activeElement === document.body && !document.querySelector("[role=dialog]")) searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const field = "mt-1 h-11 w-full rounded-xl bg-white/10 px-3 text-sm text-white";
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_24rem] [&>*]:min-w-0">
      <section className="space-y-4" aria-label="الأصناف">
        <div className={`flex items-center gap-1 rounded-xl border bg-canvas/60 pe-1.5 transition-colors focus-within:border-brand-500 ${listening ? "border-gold" : "border-ink-300/80"}`}>
          <span className="ps-3 text-ink-400" aria-hidden="true">
            <Icon name="search" className="size-4" />
          </span>
          <input
            ref={searchRef}
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            value={listening && voice.interim ? voice.interim : query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onSearchKey}
            placeholder={listening ? "قل: تنين طقم كاسات وتلات صحون…" : ALHADI ? "الاسم أو رقم القطعة أو الباركود" : "ابحث بالاسم أو امسح الباركود"}
            aria-label="بحث عن صنف أو باركود"
            className="no-search-x h-12 min-w-0 flex-1 bg-transparent px-1 text-base text-ink-900 outline-none placeholder:text-ink-400 focus-visible:outline-none"
          />
          {query && !listening ? (
            <button type="button" onClick={() => setQuery("")} aria-label="مسح البحث" className="flex size-9 items-center justify-center rounded-lg text-ink-400 hover:text-ink-900">
              <Icon name="x" className="size-4" />
            </button>
          ) : null}
          <MicToggle voice={voice} label="أضف الأصناف بالصوت" className="size-10 rounded-lg" />
        </div>
        <VoiceFailureNote voice={voice} />
        {listening ? (
          <p className="text-xs leading-relaxed text-ink-500">
            أستمع باستمرار. قل عدة أصناف معاً، أو: «احذف الأخير»، «خصم خمسة آلاف»، «قديش المجموع»، «أتمم البيع».
          </p>
        ) : null}
        <p role="status" aria-live="polite" className={`text-sm ${hint?.ok === false ? "text-rose-700" : "text-emerald-700"} ${hint ? "" : "sr-only"}`}>
          {hint ? (
            <span key={hint.tick} className="feedback-in inline-block">
              {hint.text}
            </span>
          ) : null}
        </p>

        {ALHADI ? <SectionChips value={part} onChange={setPart} /> : null}

        {choices.map((c) => (
          <div key={c.heard} role="group" aria-label={`أي ${c.heard}؟`} className="feedback-in rounded-2xl bg-paper p-3 ring-1 ring-gold/40">
            <p className="mb-2 text-sm text-ink-700">
              أي «{c.heard}» تقصد؟ <span className="text-ink-500">الكمية {c.quantity}</span>
            </p>
            <div className="flex flex-wrap gap-2">
              {c.alternatives.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => {
                    add(a.id, c.quantity);
                    setChoices((x) => x.filter((y) => y !== c));
                  }}
                  className={btn("secondary", "sm")}
                >
                  {a.fullName}
                </button>
              ))}
              <button type="button" onClick={() => setChoices((x) => x.filter((y) => y !== c))} className={btn("ghost", "sm")}>
                لا شيء منها
              </button>
            </div>
          </div>
        ))}

        {quick ? (
          <QuickItem key={quick.tick} name={quick.name} barcode={quick.barcode} fx={fx} currency={currencyWord} first={items.length === 0} onAdd={addFresh} onClose={items.length ? () => setAsked(null) : undefined} />
        ) : (
          <button type="button" onClick={() => openQuick(results.length ? "" : query.trim())} className={`${btn("secondary", "md")} w-full`}>
            <Icon name="plus" className="size-4" />
            {query.trim() && !results.length ? `بِع «${query.trim()}» كصنف جديد` : "صنف غير موجود؟ اكتب اسمه وسعره وبِعه"}
          </button>
        )}

        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
          {results.map((i) => {
            const stock = stockOf(i);
            return (
              <li key={i.id}>
                <button
                  type="button"
                  onClick={() => add(i.id)}
                  className="group flex h-full w-full flex-col items-start gap-1 rounded-2xl bg-paper p-3 text-start shadow-card ring-1 ring-ink-900/[0.05] transition duration-200 hover:ring-brand-500/40 active:scale-[0.98]"
                >
                  <span className="text-sm font-semibold leading-snug text-ink-900">{i.fullName}</span>
                  <FactsLine line={i.facts?.line} className="text-[11px] leading-snug text-ink-600" />
                  <span className="ltr-value text-[11px] text-ink-400">{i.sku}</span>
                  <span className="mt-auto flex w-full flex-wrap items-end justify-between gap-x-2 pt-1">
                    <span className="ltr-value text-base font-bold text-brand-700">{fmt(Number(i.price), decimals)}</span>
                    <span className={`text-[11px] ${stock <= 0 && i.counted ? "text-rose-600" : "text-ink-500"}`}>{stock <= 0 ? (i.counted ? "نفد" : "بلا كمية بعد") : `${Number(stock.toFixed(2))} ${i.unit}`}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {results.length === 0 && query.trim() ? <p className="py-6 text-center text-sm text-ink-500">لا صنف يطابق «{query}».</p> : null}
        {!q.trim() && !part && items.length > SHOWN ? <p className="text-center text-xs text-ink-500">يظهر أول {SHOWN} من {count(items.length, "item")}. ابحث للوصول إلى البقية.</p> : null}
      </section>

      <aside ref={cartRef} className="scroll-mt-20 space-y-4 lg:sticky lg:top-20 lg:self-start" aria-label="السلة">
        <div className="rounded-3xl bg-paper p-4 shadow-card ring-1 ring-ink-900/[0.05]">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold text-ink-900">السلة{cart.length ? ` · ${count(cart.length, "item")}` : ""}</h2>
            {cart.length ? (
              <button type="button" onClick={() => setCart([])} className={btn("ghost", "xs")}>
                تفريغ
              </button>
            ) : null}
          </div>
          {cart.length === 0 ? (
            <p className="py-8 text-center text-sm text-ink-400">{DESKTOP ? "اضغط صنفاً، أو امسح باركوده، أو اكتب اسمه." : "اضغط صنفاً، أو امسح باركوده، أو قله بالصوت."}</p>
          ) : (
            <ul className="space-y-2 lg:max-h-[22rem] lg:overflow-y-auto">
              {cart.map((l) => {
                const item = byId.get(l.id);
                if (!item && !l.fresh) return null;
                const name = nameOf(l);
                const patch = (p: Partial<Line>) => setCart((c) => c.map((x) => (x.key === l.key ? { ...x, ...p } : x)));
                const left = item?.counted ? stockOf(item) : Infinity;
                return (
                  <li key={l.key} className="rounded-2xl bg-canvas p-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <span className="pt-1.5 text-sm font-medium leading-snug text-ink-900">
                        {name}
                        {l.fresh ? <span className="ms-2 text-xs font-normal text-gold">صنف جديد</span> : null}
                      </span>
                      <button type="button" aria-label={`حذف ${name}`} onClick={() => setCart((c) => c.filter((x) => x.key !== l.key))} className="-m-1 flex size-9 shrink-0 items-center justify-center rounded-lg text-ink-400 hover:bg-rose-50 hover:text-rose-700">
                        <Icon name="x" className="size-4" />
                      </button>
                    </div>
                    <div className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] items-end gap-2">
                      {l.serial && item ? (
                        <select
                          aria-label="الرقم التسلسلي"
                          value={l.serial}
                          onChange={(e) => setCart((c) => (c.some((x) => x.id === l.id && x.serial === e.target.value) ? c : c.map((x) => (x.key === l.key ? { ...x, serial: e.target.value, key: `${x.id}:${e.target.value}` } : x))))}
                          className="ltr-value h-10 min-w-0 max-w-[9rem] rounded-xl bg-paper px-2 text-xs ring-1 ring-ink-900/10"
                        >
                          {item.serials.map((sn) => (
                            <option key={sn} value={sn}>
                              {sn}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <div className="flex h-10 items-center rounded-xl bg-paper ring-1 ring-ink-900/10">
                          <button type="button" aria-label="إنقاص" onClick={() => patch({ qty: Math.max(item?.allowFractional ? 0.25 : 1, l.qty - 1) })} className="flex h-10 w-9 items-center justify-center text-lg leading-none">
                            −
                          </button>
                          <NumberInput value={l.qty} onValue={(qty) => patch({ qty })} min={0.0001} aria-label="الكمية" className="ltr-value w-11 bg-transparent text-center text-sm font-semibold outline-none" />
                          <button type="button" aria-label="زيادة" onClick={() => patch({ qty: l.qty + 1 })} className="flex h-10 w-9 items-center justify-center text-lg leading-none">
                            +
                          </button>
                        </div>
                      )}
                      <NumberInput value={l.price} onValue={(price) => patch(l.fresh ? { price, fresh: { ...l.fresh, priceUsd: undefined } } : { price })} aria-label="السعر" className="ltr-value h-10 w-full min-w-0 rounded-xl bg-paper px-3 text-sm ring-1 ring-ink-900/10" />
                    </div>
                    <p className="mt-2 flex items-baseline justify-between gap-3 text-sm">
                      <span className="text-xs text-amber-700">{l.qty > left ? (left > 0 ? `المتوفر هنا ${Number(left.toFixed(2))} فقط` : "نفد من هذا المكان") : ""}</span>
                      <span className="ltr-value font-semibold tabular-nums text-ink-900">{fmt(l.qty * l.price, decimals)}</span>
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sell();
          }}
          className="space-y-3 rounded-3xl bg-night p-4 text-white shadow-card"
        >
          <div className="flex items-end justify-between gap-3">
            <span className="text-sm text-white/60">الإجمالي</span>
            <button type="button" onClick={() => speak(`المجموع ${said(total)} ${currencyWord}`)} className="min-w-0 text-start" aria-label={`قراءة المجموع صوتياً: ${fmt(total, decimals)} ${currency}`}>
              <span className="ltr-value block text-3xl font-bold tabular-nums [overflow-wrap:anywhere]">{fmt(total, decimals)}</span>
              <span className="block text-end text-xs text-white/50">
                <bdi>{currency}</bdi>
                {usdRate && total > 0 ? <> · نحو <bdi className="ltr-value">${fmt(total / usdRate, 2)}</bdi></> : null}
              </span>
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="طريقة الدفع">
            {(["cash", "credit"] as const).map((m) => (
              <button key={m} type="button" onClick={() => setMode(m)} aria-pressed={mode === m} className={`min-h-11 rounded-xl px-2 text-sm font-medium transition ${mode === m ? "bg-gold text-night" : "bg-white/10 text-white/70 hover:bg-white/15"}`}>
                {m === "cash" ? "نقدي" : "على الحساب"}
              </button>
            ))}
          </div>
          <label className="block text-xs text-white/60">
            {mode === "credit" ? "العميل (إلزامي)" : "العميل (اختياري)"}
            <select ref={partyRef} value={partyId} onChange={(e) => setPartyId(e.target.value)} required={mode === "credit"} className={field}>
              <option value="">{mode === "credit" ? "اختر العميل" : "زبون نقدي"}</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className={`block text-xs text-white/60 ${mode === "credit" || cashAccounts.length < 2 ? "hidden" : ""}`}>
              الصندوق
              <select value={cashId} onChange={(e) => setCashId(e.target.value)} className={field}>
                {cashAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <label className={`block text-xs text-white/60 ${mode === "credit" ? "sm:col-span-2" : ""} ${locations.length > 1 ? "" : "hidden"}`}>
              تخرج البضاعة من
              <select value={defaultLocationId} onChange={(e) => router.replace(`/accounting/pos?loc=${e.target.value}`, { scroll: false })} className={field}>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs text-white/60">
              خصم
              <input value={discount} onChange={(e) => setDiscount(e.target.value)} inputMode="decimal" autoComplete="off" placeholder="0" className={`ltr-value ${field}`} />
            </label>
            {mode === "cash" ? (
              <label className="block text-xs text-white/60">
                دفع الزبون
                <input value={paid} onChange={(e) => setPaid(e.target.value)} inputMode="decimal" autoComplete="off" placeholder={fmt(total, 0)} className={`ltr-value ${field}`} />
              </label>
            ) : null}
          </div>
          {wantedDiscount > subtotal && subtotal > 0 ? <p className="text-xs text-amber-200">الخصم أكبر من المجموع، فحُسب {fmt(disc, decimals)}.</p> : null}
          {mode === "cash" && paidNum > 0 && total > 0 ? (
            <p className={`flex flex-wrap justify-between gap-2 rounded-xl px-3 py-2 text-sm ${change >= 0 ? "bg-emerald-500/15 text-emerald-200" : "bg-rose-500/20 text-rose-200"}`}>
              <span>{change >= 0 ? "الباقي للزبون" : "ناقص"}</span>
              <span className="ltr-value font-bold">{fmt(Math.abs(change), decimals)}</span>
            </p>
          ) : null}

          {outcome && !busy ? (
            <div role={outcome.tone === "error" ? "alert" : "status"} className={`feedback-in space-y-2 rounded-xl px-3.5 py-3 text-sm ring-1 ${outcome.tone === "error" ? "bg-rose-50 text-rose-900 ring-rose-500/30" : outcome.tone === "queued" && !arrived ? "bg-sky-50 text-sky-900 ring-sky-500/30" : "bg-emerald-50 text-emerald-900 ring-emerald-500/30"}`}>
              <p>{arrived ? `وصل البيع: ${arrived.receipt?.number ?? ""}` : outcome.receipt ? `${outcome.text} · ${outcome.receipt.number}` : outcome.text}</p>
              {(outcome.receipt ?? arrived?.receipt) ? (
                <span className="flex flex-wrap gap-2">
                  <Link href={`/accounting/invoices/${(outcome.receipt ?? arrived?.receipt)!.id}`} className={btn("secondary", "xs")}>
                    الفاتورة والطباعة
                  </Link>
                  {outcome.message ? <WhatsAppLink size="xs" label="إيصال واتساب" href={outcome.message} /> : null}
                </span>
              ) : null}
            </div>
          ) : null}
          {askPay ? <p className="feedback-in rounded-xl bg-gold/15 px-3 py-2 text-sm text-gold-soft">قل «نعم» لإتمام البيع، أو اضغط الزر.</p> : null}

          <button type="submit" disabled={busy || cart.length === 0 || total <= 0} className={`${btn("primary", "md")} min-h-12 w-full !whitespace-normal text-base`}>
            {busy ? "جارٍ تسجيل البيع…" : cart.length ? `إتمام البيع · ${fmt(total, decimals)}` : "أضف أصنافاً لإتمام البيع"}
          </button>
        </form>

        {waiting.length ? (
          <section aria-label="مبيعات لم تصل الخادم" className="space-y-2 rounded-3xl bg-paper p-4 shadow-card ring-1 ring-ink-900/[0.05]">
            <h3 className="text-sm font-semibold text-ink-900">مبيعات محفوظة على هذا الجهاز</h3>
            <ul className="space-y-2">
              {waiting.map((e) => (
                <li key={e.idempotencyKey} className="rounded-xl bg-canvas p-3 text-sm">
                  <p className="flex flex-wrap justify-between gap-x-3">
                    <span>
                      {e.summary.item} · {e.summary.route}
                    </span>
                    <bdi className="font-semibold">{e.summary.quantity}</bdi>
                  </p>
                  {e.status === "failed" ? (
                    <>
                      <p className="mt-1 text-xs text-rose-700">{e.lastError?.message}</p>
                      <span className="mt-2 flex flex-wrap gap-2">
                        <button type="button" onClick={() => void restore(e)} className={btn("primary", "xs")}>
                          أعده إلى السلة
                        </button>
                        <button type="button" onClick={() => void manager.retry(e.idempotencyKey)} className={btn("secondary", "xs")}>
                          أعد الإرسال
                        </button>
                      </span>
                    </>
                  ) : (
                    <p className="mt-1 text-xs text-sky-700">{e.status === "syncing" ? "يُرسل الآن…" : queue.online ? "بانتظار رد الخادم، ويُعاد وحده" : "بانتظار عودة الإنترنت"}</p>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </aside>

      {/* الهاتف: السلة تحت الأصناف، فالمجموع حاضر دائماً وبضغطة يصل إليها */}
      {cart.length ? (
        <button
          type="button"
          onClick={() => cartRef.current?.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })}
          className="pos-cart-bar no-print sticky bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-20 flex min-h-12 items-center justify-between gap-3 rounded-2xl bg-gold px-4 text-night shadow-lift lg:hidden"
        >
          <span className="text-sm font-semibold">السلة · {count(cart.length, "item")}</span>
          <span className="ltr-value text-base font-bold tabular-nums">{fmt(total, decimals)}</span>
        </button>
      ) : null}
    </div>
  );
}
