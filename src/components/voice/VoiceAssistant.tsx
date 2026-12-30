"use client";
// المساعد (Ctrl/⌘ + K، أو زر الميكروفون): بحث وسؤال وحساب وتنقل، كتابةً أو كلاماً، في نافذة واحدة.
//   بحث:   «كاسات زرقا أرخص من خمسين ألف ومتوفرة» — النتائج تظهر أثناء الكلام من فهرس في المتصفح (يعمل دون اتصال).
//   متابعة: «بس الكبيرة»، «الأرخص»، «افتح التاني».   سؤال: «قديش بعنا مبارح»، «رصيد أبو أحمد»، «شو لازم نطلب».
//   حساب:  «تلاتة ضرب ألفين وخمسمية»، «كم مية دولار بالليرة».   تنقل: «افتح التقارير».
// المحادثة المتواصلة: يجيب بصوته ثم يعود يستمع، حتى يوقفه المستخدم. ما يُختار بعد جملة يُحفظ على الجهاز فيُقدَّم أول مرة قادمة.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { EDITION } from "@/core/edition";
import { currencyUnit } from "@/core/accounting/currency";
import type { AssistantAnswer, AssistantInvoice, AssistantItem, AssistantParty } from "@/core/services/assistant";
import { count } from "@/lib/arabic";
import { SearchIndex } from "@/lib/search/engine";
import { applyFilter, chipsOf, hasFilter, isFollowUp, pickedNumber, refineQuery, understandQuery, withoutChip, type ItemQuery } from "@/lib/search/query";
import { normalizeArabic } from "@/lib/search/text";
import { playCue } from "@/lib/sound";
import { useVoiceButtons } from "@/lib/voice/speech";
import { loadAssistItems, type AssistItems } from "@/lib/voice/assist-data";
import { calculate, spokenResult } from "@/lib/voice/calculator";
import { recall, remember } from "@/lib/voice/memory";
import { isSpeaking, speak } from "@/lib/voice/speak";
import { useVoice } from "@/lib/voice/useVoice";
import { Icon } from "@/components/shell/icons";
import { btn } from "@/components/ui/styles";
import { MicGlyph, VoiceFailureNote } from "./SearchBox";
import { VoiceWave } from "./VoiceWave";

export interface AssistantPage {
  href: string;
  label: string;
}

interface ServerReply {
  q: string;
  answer: AssistantAnswer | null;
  parties: AssistantParty[];
  invoices: AssistantInvoice[];
}

const fmt = (v: string | number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(Number(v));
const NAVIGATE = /^(?:افتح|افتحلي|روح|روحي|خدني|وديني|انتقل|ادخل|فوت|اعرض|فرجيني|ورجيني)(?: علي| الي| ل| عال)? (?:صفحه )?/;
const SHOWN = 30;

/** تلميحات تناسب ما عند المستخدم: لا تُقترح المحاسبة لمن لا يراها. */
const TIPS = {
  items: ["شو لازم نطلب؟", "أرخص شي متوفر", "وين الكراتين؟"],
  money: ["قديش بعنا اليوم؟", "مين أكتر واحد عليه؟", "كم في الصندوق؟", "قديش ربحنا هالشهر؟"],
  calc: ["كم مية دولار بالليرة", "عشرين بالمية من مليون ونص"],
};

export function VoiceAssistant({ pages, storeId }: { pages: readonly AssistantPage[]; storeId: string }) {
  const [open, setOpen] = useState(false);
  const [openWith, setOpenWith] = useState<"keyboard" | "voice">("keyboard");
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyK") {
        e.preventDefault();
        setOpenWith(e.shiftKey ? "voice" : "keyboard");
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const mic = useVoiceButtons();
  const show = (how: "keyboard" | "voice") => {
    setOpenWith(how);
    setOpen(true);
  };
  return (
    <>
      <div className="flex items-center rounded-full bg-paper shadow-card ring-1 ring-ink-900/5 transition hover:ring-brand-500/30">
        <button type="button" onClick={() => show("keyboard")} className={`flex h-9 items-center gap-2 ps-3 text-xs text-ink-600 hover:text-ink-900 ${!mic ? "rounded-full pe-3" : "rounded-s-full pe-1.5"}`} aria-label="ابحث أو اسأل (Ctrl+K)">
          <Icon name="search" className="size-4" />
          <span className="hidden sm:inline">ابحث أو اسأل…</span>
          <kbd className="hidden rounded-md bg-ink-900/5 px-1.5 py-0.5 font-sans text-[10px] text-ink-500 md:inline">Ctrl K</kbd>
        </button>
        {!mic ? null : (
          <button type="button" onClick={() => show("voice")} className="flex h-9 w-9 items-center justify-center rounded-e-full text-brand-600 hover:bg-ink-900/5" aria-label="اسأل بالصوت">
            <MicGlyph className="size-4" />
          </button>
        )}
      </div>
      {open ? <AssistantPanel pages={pages} storeId={storeId} startWithVoice={openWith === "voice"} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function AssistantPanel({ pages, storeId, startWithVoice, onClose }: { pages: readonly AssistantPage[]; storeId: string; startWithVoice: boolean; onClose: () => void }) {
  const router = useRouter();
  const mic = useVoiceButtons();
  const [text, setText] = useState("");
  const [context, setContext] = useState<ItemQuery | null>(null);
  const [data, setData] = useState<AssistItems | null>(null);
  const [offline, setOffline] = useState(false);
  const [reply, setReply] = useState<ServerReply | null>(null);
  const [asking, setAsking] = useState(false);
  const [active, setActive] = useState(0);
  const [talk, setTalk] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const spoken = useRef("");
  const byVoice = useRef(false);

  // ── الفهرس المحلي ──
  useEffect(() => {
    let alive = true;
    loadAssistItems(storeId, (d) => alive && setData(d)).catch(() => alive && setOffline(true));
    return () => {
      alive = false;
    };
  }, [storeId]);
  const index = useMemo(() => new SearchIndex(data?.items ?? [], (i) => ({ name: i.name, codes: [i.sku, i.barcode, ...(i.facts?.codes ?? [])], extra: [i.category, i.brand, i.facts?.words] })), [data]);
  const currency = currencyUnit(data?.currency ?? "SYP");

  // ── فهم النص الحالي ──
  const typed = useDeferredValue(text);
  const calc = useMemo(() => {
    const c = typed.trim() ? calculate(typed, { rate: data?.usdRate ?? undefined }) : null;
    return c && c.expression.includes(" ") ? c : null;
  }, [typed, data?.usdRate]);
  const asked = useMemo<ItemQuery>(() => {
    const next = understandQuery(typed.replace(NAVIGATE, ""));
    return context && typed.trim() && isFollowUp(typed, next) ? refineQuery(context, next) : typed.trim() ? next : (context ?? { text: "", filter: {} });
  }, [typed, context]);

  const items = useMemo<AssistantItem[]>(() => {
    if (!data || calc || (!asked.text && !hasFilter(asked.filter))) return [];
    const pool = asked.text ? index.search(asked.text, 400).map((h) => h.item) : data.items;
    const list = applyFilter(pool, asked.filter, (i) => ({ price: Number(i.price), onHand: Number(i.onHand), low: i.low, priceUsd: i.priceUsd === null ? null : Number(i.priceUsd) }), data.usdRate);
    // ما اختاره المستخدم سابقاً لهذه الجملة يتقدّم
    const known = recall(storeId, asked.text);
    return known ? [...list.filter((i) => i.id === known), ...list.filter((i) => i.id !== known)] : list;
  }, [asked, calc, data, index, storeId]);

  const pageIndex = useMemo(() => new SearchIndex(pages, (p) => ({ name: p.label })), [pages]);
  const wantsPage = NAVIGATE.test(`${normalizeArabic(typed)} `);
  const foundPages = useMemo(() => {
    const q = normalizeArabic(typed).replace(NAVIGATE, "");
    return q ? pageIndex.search(q, 4).filter((h) => h.score >= (wantsPage ? 0.45 : 0.7)).map((h) => h.item) : [];
  }, [pageIndex, typed, wantsPage]);

  // ── سؤال الخادم: الأجوبة والأشخاص والفواتير ──
  useEffect(() => {
    const q = typed.trim();
    if (q.length < 2 || calc) return;
    const abort = new AbortController();
    const id = setTimeout(async () => {
      setAsking(true);
      try {
        const res = await fetch(`/api/assist?q=${encodeURIComponent(q)}`, { signal: abort.signal, cache: "no-store", headers: { "x-kairos-section": EDITION.id } });
        const body = (await res.json()) as { ok: boolean } & Omit<ServerReply, "q">;
        if (body.ok) setReply({ q, answer: body.answer, parties: body.parties, invoices: body.invoices });
        setOffline(false);
      } catch (e) {
        if (!(e instanceof DOMException && e.name === "AbortError")) setOffline(true);
      } finally {
        if (!abort.signal.aborted) setAsking(false);
      }
    }, byVoice.current ? 60 : 260);
    return () => {
      clearTimeout(id);
      abort.abort();
    };
  }, [typed, calc]);
  const fresh = reply && reply.q === typed.trim() && !calc ? reply : null;
  const answer = fresh?.answer ?? null;

  type Row = { key: string; href: string; kind: string; title: string; note?: string; side?: string; warn?: boolean; item?: AssistantItem };
  const rows = useMemo<Row[]>(() => {
    const p: Row[] = foundPages.map((x) => ({ key: `p${x.href}`, href: x.href, kind: "صفحة", title: x.label }));
    const people: Row[] = (fresh?.parties ?? []).map((x) => {
      const b = Number(x.balance);
      return { key: x.id, href: `/accounting/parties/${x.id}`, kind: x.kind === "supplier" ? "مورد" : "زبون", title: x.name, note: x.phone ?? undefined, side: b === 0 ? "مسدَّد" : `${b > 0 ? "عليه" : "له"} ${fmt(Math.abs(b))}` };
    });
    const bills: Row[] = (fresh?.invoices ?? []).map((x) => ({ key: x.id, href: `/accounting/invoices/${x.id}`, kind: "فاتورة", title: x.number, note: `${x.party ?? "نقدي"} · ${x.date}`, side: fmt(x.total) }));
    const goods: Row[] = items.slice(0, SHOWN).map((x) => ({
      key: x.id,
      href: `/catalog/${x.templateId}`,
      kind: "صنف",
      title: x.name,
      note: [Number(x.onHand) <= 0 ? "نفد" : `متوفر ${fmt(x.onHand)} ${x.unit}`, ...(x.facts?.line ?? []).map((f) => `\u2068${f}\u2069`)].join(" · "),
      warn: Number(x.onHand) <= 0,
      side: fmt(x.price),
      item: x,
    }));
    return wantsPage ? [...p, ...goods, ...people, ...bills] : [...bills, ...people, ...goods, ...p];
  }, [foundPages, fresh, items, wantsPage]);
  const current = Math.min(active, Math.max(rows.length - 1, 0));

  const close = useCallback(() => {
    window.speechSynthesis?.cancel();
    onClose();
  }, [onClose]);
  const go = useCallback(
    (row: Row) => {
      if (row.item && asked.text) remember(storeId, asked.text, row.item.id);
      close();
      router.push(row.href);
    },
    [asked.text, close, router, storeId],
  );

  // ── الصوت ──
  const voice = useVoice({
    handsFree: talk,
    pause: isSpeaking,
    onInterim: (t) => {
      byVoice.current = true;
      setText(t);
      setActive(0);
    },
    onHeard: ({ alternatives }) => {
      byVoice.current = true;
      // اختيار نتيجة معروضة: «افتح التاني»
      for (const a of alternatives) {
        const n = pickedNumber(a, rows.length);
        if (n !== null) {
          playCue("success");
          go(rows[n - 1]!);
          return;
        }
      }
      if (alternatives.some((a) => /^(خلص|سكر|اغلاق|اغلق|وقف|شكرا|يسلمو|تمام شكرا)$/.test(normalizeArabic(a)))) return close();
      if (alternatives.some((a) => /^(من جديد|امسح|بحث جديد|غيره)$/.test(normalizeArabic(a)))) {
        setContext(null);
        setText("");
        return;
      }
      const best = pickAlternative(alternatives, index);
      const next = understandQuery(best);
      if (!(context && isFollowUp(best, next))) setContext(null);
      setText(best);
      setActive(0);
      playCue("scan");
    },
  });
  const listening = voice.state !== "idle";

  // ينطق الجواب مرة لما سُئل بالصوت
  const settled = !listening || voice.interim === "";
  useEffect(() => {
    if (!byVoice.current || !typed.trim() || !settled) return;
    const say = calc ? spokenResult(calc, currency) : answer ? answer.text : fresh && items.length ? (items.length === 1 ? items[0]!.name : `${count(items.length, "item")}، أولها ${items[0]!.name}`) : fresh && !rows.length ? `لم أجد ${typed}` : null;
    const key = `${typed}|${say}`;
    if (!say || spoken.current === key) return;
    spoken.current = key;
    speak(say);
  }, [answer, calc, currency, fresh, items, rows.length, settled, typed]);

  // ما استقر من بحث يصير سياقاً للجملة التالية
  useEffect(() => {
    if (listening || !typed.trim() || calc || answer) return;
    const id = setTimeout(() => {
      if (asked.text || hasFilter(asked.filter)) setContext(asked);
    }, 900);
    return () => clearTimeout(id);
  }, [answer, asked, calc, listening, typed]);

  // ── النافذة: تركيز محصور، وإغلاق بـ Escape ──
  const startRef = useRef(voice.start);
  useEffect(() => {
    startRef.current = voice.start;
  });
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    document.body.style.overflow = "hidden";
    if (startWithVoice) {
      panelRef.current?.focus(); // لتصل مفاتيح Escape والأسهم إلى النافذة، بلا لوحة مفاتيح على الهاتف
      startRef.current();
    }
    else inputRef.current?.focus();
    return () => {
      document.body.style.overflow = "";
      before?.focus?.();
    };
  }, [startWithVoice]);
  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      if (listening) voice.cancel();
      else close();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const to = Math.max(0, Math.min(rows.length - 1, current + (e.key === "ArrowDown" ? 1 : -1)));
      setActive(to);
      listRef.current?.children[to]?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter" && e.target === inputRef.current) {
      e.preventDefault();
      if (rows[current]) go(rows[current]!);
      else if (answer?.href) {
        close();
        router.push(answer.href);
      }
    } else if (e.key === "Tab") {
      const f = [...(panelRef.current?.querySelectorAll<HTMLElement>("a[href],button:not([disabled]),input") ?? [])];
      const at = f.indexOf(document.activeElement as HTMLElement);
      if (e.shiftKey ? at <= 0 : at === f.length - 1) {
        e.preventDefault();
        f[e.shiftKey ? f.length - 1 : 0]?.focus();
      }
    }
  }

  const chips = answer ? [] : chipsOf(asked.filter); // سؤال له جواب: مرشّحات البحث لا تعنيه
  const refined = context !== null && typed.trim() !== "" && asked.text !== understandQuery(typed).text;
  const money = pages.some((p) => p.href === "/accounting");
  const tips = [...(money ? TIPS.money : []), ...TIPS.items, ...(data?.usdRate ? TIPS.calc : TIPS.calc.slice(1))];
  const nothing = typed.trim().length >= 2 && !rows.length && !answer && !calc && !asking && (fresh !== null || offline);

  return createPortal(
    <div className="fixed inset-0 z-[60] flex justify-center bg-black/70 sm:p-6 sm:pt-[8vh]" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div
        ref={panelRef}
        role="dialog"
        tabIndex={-1}
        aria-modal="true"
        aria-label={!mic ? "المساعد: بحث وسؤال" : "المساعد: بحث وسؤال بالكتابة أو الصوت"}
        onKeyDown={onKeyDown}
        className="assistant-in flex h-dvh w-full max-w-2xl flex-col overflow-hidden bg-paper text-ink-900 shadow-2xl outline-none sm:h-auto sm:max-h-[78vh] sm:rounded-3xl sm:ring-1 sm:ring-ink-900/10"
      >
        {/* الخانة والميكروفون */}
        <div className="border-b border-ink-900/5 p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <div className={`flex items-center gap-2 rounded-2xl border bg-canvas pe-1.5 transition-colors ${listening ? "border-gold" : "border-ink-300/60 focus-within:border-brand-500"}`}>
            <span className="ps-3.5 text-ink-400" aria-hidden="true">
              <Icon name="search" className="size-5" />
            </span>
            <input
              ref={inputRef}
              type="search"
              enterKeyHint="search"
              autoComplete="off"
              value={text}
              onChange={(e) => {
                byVoice.current = false;
                setText(e.target.value);
                setActive(0);
              }}
              placeholder={listening ? "أسمعك… تكلّم" : "ابحث، اسأل، أو احسب"}
              aria-label="ابحث أو اسأل أو احسب"
              role="combobox"
              aria-expanded={rows.length > 0}
              aria-controls="assistant-results"
              aria-activedescendant={rows.length ? `assistant-${current}` : undefined}
              className="no-search-x h-14 min-w-0 flex-1 bg-transparent text-base text-ink-900 outline-none placeholder:text-ink-400 focus-visible:outline-none"
            />
            {text && !listening ? (
              <button
                type="button"
                onClick={() => {
                  setText("");
                  setContext(null);
                  inputRef.current?.focus();
                }}
                aria-label="مسح"
                className="flex size-10 items-center justify-center rounded-xl text-ink-400 hover:text-ink-900"
              >
                <Icon name="x" className="size-4" />
              </button>
            ) : null}
            {!mic ? null : (
              <button
                type="button"
                onClick={() => (listening ? voice.stop() : voice.start())}
                aria-pressed={listening}
                aria-label={listening ? "إنهاء الاستماع" : "تكلّم"}
                className={`flex h-11 min-w-11 items-center justify-center gap-2 rounded-xl px-3 font-semibold transition-colors ${listening ? "bg-gold text-night" : "bg-brand-500/15 text-brand-700 hover:bg-brand-500/25"}`}
              >
                {listening ? <VoiceWave level={voice.level} bars={7} className="h-5" /> : <MicGlyph className="size-5" />}
              </button>
            )}
            <button type="button" onClick={close} aria-label="إغلاق المساعد" className="flex size-10 items-center justify-center rounded-xl text-ink-500 hover:text-ink-900 sm:hidden">
              <Icon name="close" className="size-5" />
            </button>
          </div>
          <VoiceFailureNote voice={voice} className="mt-2" />
          {chips.length || refined ? (
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
              {refined ? <span className="text-ink-500">ضمن «{context!.text || "السابق"}»:</span> : null}
              {chips.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => {
                    setContext({ text: asked.text, filter: withoutChip(asked.filter, c.key) });
                    setText("");
                  }}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-gold/15 px-3 font-medium text-gold-soft hover:bg-gold/25"
                >
                  {c.label}
                  <Icon name="x" className="size-3" />
                  <span className="sr-only">إزالة</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {/* النتائج */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2" aria-busy={asking}>
          {calc ? (
            <div className="feedback-in m-1 rounded-2xl bg-gold p-4 text-night">
              <p className="ltr-value text-sm text-night/75">{calc.expression}</p>
              <p className="ltr-value mt-1 text-3xl font-bold tabular-nums [overflow-wrap:anywhere]">
                {calc.currency === "USD" ? "$" : ""}
                {calc.display}
              </p>
              {calc.currency === "BASE" ? <p className="text-sm">{currency}</p> : null}
              <div className="mt-3 flex gap-2">
                <button type="button" onClick={() => speak(spokenResult(calc, currency))} className="min-h-9 rounded-lg bg-night/10 px-3 text-sm hover:bg-night/20">
                  اقرأ
                </button>
                <button type="button" onClick={() => void navigator.clipboard?.writeText(String(Math.round(calc.value * 1e4) / 1e4)).then(() => playCue("scan"))} className="min-h-9 rounded-lg bg-night/10 px-3 text-sm hover:bg-night/20">
                  نسخ
                </button>
              </div>
            </div>
          ) : null}

          {answer ? (
            <section aria-live="polite" className="feedback-in m-1 rounded-2xl bg-emerald-50 p-4 text-emerald-900 ring-1 ring-emerald-500/20">
              <p className="text-lg font-semibold leading-relaxed">{answer.text}</p>
              {answer.rows?.length ? (
                <dl className="mt-3 divide-y divide-emerald-500/15 text-sm">
                  {answer.rows.map((r) => {
                    const line = (
                      <>
                        <dt className="min-w-0">{r.label}</dt>
                        <dd className="ltr-value shrink-0 font-semibold tabular-nums">{r.value}</dd>
                      </>
                    );
                    return r.href ? (
                      <Link key={r.label} href={r.href} onClick={close} className="flex min-h-10 items-center justify-between gap-3 hover:text-white">
                        {line}
                      </Link>
                    ) : (
                      <div key={r.label} className="flex min-h-10 items-center justify-between gap-3">
                        {line}
                      </div>
                    );
                  })}
                </dl>
              ) : null}
              {answer.href ? (
                <Link href={answer.href} onClick={close} className="mt-3 inline-flex min-h-9 items-center gap-1.5 text-sm font-medium underline underline-offset-4">
                  التفاصيل
                </Link>
              ) : null}
            </section>
          ) : null}

          {items.length > 1 ? <p className="px-3 pb-1 pt-2 text-xs text-ink-500">{count(items.length, "item")}{items.length > SHOWN ? `، يظهر أول ${SHOWN}` : ""}</p> : null}
          <ul ref={listRef} id="assistant-results" role="listbox" aria-label="النتائج">
            {rows.map((r, i) => (
              <li key={r.key} id={`assistant-${i}`} role="option" aria-selected={i === current}>
                <Link
                  href={r.href}
                  tabIndex={-1}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                    e.preventDefault();
                    go(r);
                  }}
                  onMouseMove={() => i !== current && setActive(i)}
                  className={`flex min-h-14 items-center gap-3 rounded-xl px-3 py-2 ${i === current ? "bg-brand-500/10" : ""}`}
                >
                  <span className="ltr-value w-5 shrink-0 text-center text-xs text-ink-400" aria-hidden="true">
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium leading-snug text-ink-900">{r.title}</span>
                    <span className={`block text-xs ${r.warn ? "text-rose-600" : "text-ink-500"}`}>
                      {r.kind === "صنف" ? "" : `${r.kind}${r.note ? " · " : ""}`}
                      {r.note ? <bdi>{r.note}</bdi> : null}
                    </span>
                  </span>
                  {r.side ? <span className="shrink-0 text-sm font-semibold tabular-nums text-ink-800">{r.side}</span> : null}
                </Link>
              </li>
            ))}
          </ul>

          {nothing ? (
            <div className="px-6 py-8 text-center text-sm text-ink-600">
              <p className="font-medium text-ink-900">لم أجد «{typed}»</p>
              <p className="mt-1">{offline ? "أنت دون اتصال: يعمل البحث في الأصناف فقط." : "جرّب كلمة أقصر، أو اسم الصنف بلا وصف."}</p>
            </div>
          ) : null}

          {!typed.trim() && !context ? (
            <div className="px-3 pb-4 pt-3">
              <p className="mb-2.5 text-sm text-ink-600">{listening ? "تكلّم كما تتكلم مع موظفك:" : "جرّب مثلاً:"}</p>
              <div className="flex flex-wrap gap-2">
                {tips.map((x) => (
                  <button
                    key={x}
                    type="button"
                    onClick={() => {
                      byVoice.current = false;
                      setText(x);
                    }}
                    className="min-h-10 rounded-full bg-canvas px-4 text-sm text-ink-700 ring-1 ring-ink-900/5 hover:ring-brand-500/40"
                  >
                    {x}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink-900/5 px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          {!mic ? null : (
            <button
              type="button"
              onClick={() => {
                setTalk((t) => !t);
                if (!talk && !listening) voice.start();
              }}
              aria-pressed={talk}
              className={btn(talk ? "primary" : "ghost", "xs")}
            >
              {talk ? "محادثة متواصلة: تعمل" : "محادثة متواصلة"}
            </button>
          )}
          <span className="hidden text-[11px] text-ink-500 sm:inline">الأسهم للتنقل · Enter للفتح · Esc للإغلاق</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** من احتمالات المتعرّف: الأول، إلا إن طابق غيرُه أصناف المتجر مطابقة قوية وأوضح منه. */
function pickAlternative(alternatives: readonly string[], index: SearchIndex<AssistantItem>): string {
  const first = alternatives[0] ?? "";
  if (calculate(first, {})?.expression.includes(" ")) return first;
  const score = (a: string) => index.search(understandQuery(a).text || a, 1)[0]?.score ?? 0;
  let win = first;
  let value = score(first);
  alternatives.slice(1).forEach((a, i) => {
    const v = score(a) - (i + 1) * 0.03;
    if (v >= 0.7 && v > value + 0.1) [win, value] = [a, v];
  });
  return win;
}
