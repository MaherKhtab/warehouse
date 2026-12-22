"use client";
// المساعد الصوتي (Ctrl/⌘ + K): اكتب أو تكلّم —
//   • حساب: «تلاتة ضرب ألفين وخمسمية زائد عشرة بالمية»، «كم مية دولار بالليرة» ← النتيجة تُعرض وتُقرأ.
//   • سؤال: «رصيد أبو أحمد»، «مبيعات اليوم»، «كم في الصندوق»، «كم بقي من طقم الكاسات».
//   • بحث وتنقل: الأصناف والعملاء والفواتير وصفحات النظام.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { calculate, spokenResult, type CalcResult } from "@/lib/voice/calculator";
import { normalizeArabic } from "@/lib/voice/interpret";
import { useSpeechRecognition, useSpeechSupported } from "@/lib/voice/speech";
import { canSpeak, speak } from "@/lib/voice/speak";
import { assistantSearchAction, type AssistantResponse } from "@/server/actions/accounting";
import { MicButton } from "./VoiceInput";

export interface AssistantPage {
  href: string;
  label: string;
}

const fmt = (v: string | number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(Number(v));

const EXAMPLES = ["رصيد أبو أحمد", "مبيعات اليوم", "تلاتة ضرب ألفين وخمسمية", "كم مية دولار بالليرة", "كم بقي من طقم الكاسات"];

export function VoiceAssistant({ pages }: { pages: readonly AssistantPage[] }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [data, setData] = useState<AssistantResponse | null>(null);
  const [active, setActive] = useState(0);
  const [, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);
  const lastSpoken = useRef("");
  const fromVoice = useRef(false);
  const router = useRouter();
  const supported = useSpeechSupported();
  const speech = useSpeechRecognition();

  // فتح بالاختصار
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (open) requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  const runSearch = useCallback((q: string) => {
    if (q.trim().length < 2) {
      setData(null);
      return;
    }
    startTransition(async () => {
      const res = await assistantSearchAction(q);
      setData(res);
    });
  }, []);

  // البحث بعد توقف الكتابة
  useEffect(() => {
    const t = setTimeout(() => runSearch(query), 220);
    return () => clearTimeout(t);
  }, [query, runSearch]);

  const usdRate = data?.usdRate ?? null;
  const calc: CalcResult | null = useMemo(() => (query.trim() ? calculate(query, { rate: usdRate ?? undefined }) : null), [query, usdRate]);
  const answer = data?.result?.answer ?? null;

  // القراءة الصوتية لما سُئل بالصوت (مرة لكل جواب)
  useEffect(() => {
    if (!fromVoice.current || !canSpeak()) return;
    const text = calc && calc.expression.includes(" ") ? spokenResult(calc, data?.currency === "SYP" ? "ليرة" : (data?.currency ?? "")) : answer?.text;
    if (text && text !== lastSpoken.current) {
      lastSpoken.current = text;
      speak(text);
    }
  }, [calc, answer, data?.currency]);

  const matchedPages = useMemo(() => {
    const q = normalizeArabic(query);
    if (!q) return pages.slice(0, 6);
    return pages.filter((p) => normalizeArabic(p.label).includes(q)).slice(0, 5);
  }, [pages, query]);

  const links = useMemo(() => {
    const r = data?.result;
    return [
      ...(answer?.href ? [{ href: answer.href, label: answer.text, kind: "جواب" }] : []),
      ...matchedPages.map((p) => ({ href: p.href, label: p.label, kind: "صفحة" })),
      ...(r?.items ?? []).map((i) => ({ href: `/catalog?q=${encodeURIComponent(i.sku)}`, label: `${i.name} — ${fmt(i.price)} · متوفر ${fmt(i.onHand)} ${i.unit}`, kind: "صنف" })),
      ...(r?.parties ?? []).map((p) => ({
        href: `/accounting/parties/${p.id}`,
        label: `${p.name} — ${Number(p.balance) === 0 ? "مسدَّد" : Number(p.balance) > 0 ? `عليه ${fmt(p.balance)}` : `له ${fmt(-Number(p.balance))}`}`,
        kind: p.kind === "supplier" ? "مورد" : "عميل",
      })),
      ...(r?.invoices ?? []).map((i) => ({ href: `/accounting/invoices/${i.id}`, label: `${i.number} — ${i.party ?? "نقدي"} — ${fmt(i.total)}`, kind: "فاتورة" })),
    ];
  }, [data, answer, matchedPages]);

  function go(href: string) {
    setOpen(false);
    router.push(href);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, Math.max(links.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter" && links[active]) {
      e.preventDefault();
      go(links[active]!.href);
    }
  }

  const listening = speech.state === "listening";
  const shown = listening ? speech.transcript || query : query;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-xs text-ink-600 shadow-card ring-1 ring-ink-900/5 transition hover:text-ink-900 hover:ring-brand-500/30"
        aria-label="المساعد: ابحث أو احسب أو اسأل بالصوت (Ctrl+K)"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" className="size-4" aria-hidden="true">
          <circle cx="11" cy="11" r="6.5" />
          <path d="m20 20-3.8-3.8" />
        </svg>
        <span className="hidden sm:inline">ابحث، احسب، اسأل…</span>
        <kbd className="hidden rounded-md bg-ink-900/5 px-1.5 py-0.5 font-sans text-[10px] text-ink-500 md:inline">Ctrl K</kbd>
      </button>

      {open ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-ink-950/40 p-4 pt-[10vh] backdrop-blur-sm" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label="المساعد" className="pop-in w-full max-w-xl overflow-hidden rounded-3xl bg-white shadow-2xl ring-1 ring-ink-900/10">
            <div className="flex items-center gap-2 border-b border-ink-900/5 p-3">
              <input
                ref={inputRef}
                value={shown}
                onChange={(e) => {
                  fromVoice.current = false;
                  setQuery(e.target.value);
                  setActive(0);
                }}
                onKeyDown={onKeyDown}
                placeholder="اكتب أو اضغط الميكروفون وتكلّم…"
                aria-label="سؤال أو بحث أو عملية حسابية"
                className="h-11 flex-1 rounded-xl bg-canvas px-3 text-base outline-none focus:ring-2 focus:ring-brand-500/40"
              />
              {supported ? (
                <MicButton
                  listening={listening}
                  label={listening ? "إيقاف" : "تكلّم"}
                  onClick={() => {
                    if (listening) speech.stop();
                    else {
                      fromVoice.current = true;
                      lastSpoken.current = "";
                      speech.start();
                    }
                  }}
                />
              ) : null}
            </div>
            <VoiceSync state={speech.state} transcript={speech.transcript} onFinal={(t) => {
              setQuery(t);
              setActive(0);
              speech.reset();
            }} />

            <div className="max-h-[60vh] overflow-y-auto p-2">
              {calc && calc.expression.includes(" ") ? (
                <div className="m-1 rounded-2xl bg-gradient-to-l from-brand-600 to-brand-500 p-4 text-white">
                  <p className="ltr-value text-xs text-white/70">{calc.expression}</p>
                  <p className="ltr-value mt-1 text-3xl font-bold tabular-nums">
                    {calc.currency === "USD" ? "$" : ""}
                    {calc.display}
                    {calc.currency === "BASE" ? ` ${data?.currency ?? ""}` : ""}
                  </p>
                  <div className="mt-2 flex gap-2">
                    <button type="button" onClick={() => speak(spokenResult(calc, data?.currency === "SYP" ? "ليرة" : (data?.currency ?? "")))} className="rounded-lg bg-white/15 px-2.5 py-1 text-xs hover:bg-white/25">
                      اقرأ النتيجة
                    </button>
                    <button type="button" onClick={() => navigator.clipboard?.writeText(String(Math.round(calc.value * 10000) / 10000))} className="rounded-lg bg-white/15 px-2.5 py-1 text-xs hover:bg-white/25">
                      نسخ
                    </button>
                  </div>
                </div>
              ) : null}

              {answer ? (
                <div className="m-1 rounded-2xl bg-emerald-50 p-4 text-emerald-900 ring-1 ring-emerald-600/15">
                  <p className="text-lg font-semibold">{answer.text}</p>
                </div>
              ) : null}

              {links.length > 0 ? (
                <ul role="listbox" aria-label="النتائج" className="mt-1">
                  {links.map((l, i) => (
                    <li key={`${l.kind}-${l.href}-${i}`} role="option" aria-selected={i === active}>
                      <Link
                        href={l.href}
                        onClick={() => setOpen(false)}
                        onMouseEnter={() => setActive(i)}
                        className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors ${i === active ? "bg-brand-500/10 text-ink-900" : "text-ink-700"}`}
                      >
                        <span className="w-12 shrink-0 text-[11px] text-ink-400">{l.kind}</span>
                        <span className="min-w-0 truncate">{l.label}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : query.trim().length >= 2 && !calc ? (
                <p className="p-4 text-center text-sm text-ink-500">لا نتائج لـ «{query}».</p>
              ) : null}

              {!query ? (
                <div className="p-3">
                  <p className="mb-2 text-xs text-ink-500">جرّب أن تقول أو تكتب:</p>
                  <div className="flex flex-wrap gap-2">
                    {EXAMPLES.map((x) => (
                      <button key={x} type="button" onClick={() => setQuery(x)} className="rounded-full bg-canvas px-3 py-1.5 text-xs text-ink-700 ring-1 ring-ink-900/5 hover:ring-brand-500/40">
                        {x}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
            <p className="border-t border-ink-900/5 px-4 py-2 text-[11px] text-ink-400">
              ↑↓ للتنقل · Enter للفتح · Esc للإغلاق{supported ? " · الصوت يعمل في Chrome وEdge" : ""}
            </p>
          </div>
        </div>
      ) : null}
    </>
  );
}

/** يمرّر النص النهائي من التعرف على الكلام إلى الحقل (حدث خارجي ← setState في معالج، لا في جسم التأثير). */
function VoiceSync({ state, transcript, onFinal }: { state: string; transcript: string; onFinal: (t: string) => void }) {
  const handler = useRef(onFinal);
  useEffect(() => {
    handler.current = onFinal;
  });
  useEffect(() => {
    if (state !== "done" || !transcript) return;
    const id = setTimeout(() => handler.current(transcript), 0);
    return () => clearTimeout(id);
  }, [state, transcript]);
  return null;
}
