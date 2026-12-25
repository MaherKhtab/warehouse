"use client";
// محادثة غرفة التحكم: تكتب أو تتكلم، فترى بطاقة بما سيتغيّر، ثم توافق. لا شيء يُنفَّذ قبل الموافقة.
// ما نُفّذ سابقاً يأتي من الخادم (lines)؛ وما لم يُنفَّذ بعد (بطاقات، أجوبة، أسئلة) يعيش هنا.
//
// بالصوت: بعد سماع الأمر تُنطق الخطة ثم يُسمع جوابك: «نفّذ» أو «إلغاء» أو أمر معدَّل. ما له أثر على بيانات
// الزبون أو اشتراكه أو على أكثر من زبون (mustClick) لا يُقبل إلا بالضغط.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { EditionId } from "@/core/editions";
import type { Attention, ConsoleContext, DoneReply } from "@/core/services/console";
import { useSpeechRecognition, useSpeechSupported } from "@/lib/voice/speech";
import { TurnView, type TurnHandlers } from "./Cards";
import { Dial, type DialGroup, type DialItem } from "./Dial";
import { KxIcon } from "./icons";
import { Needs } from "./Needs";
import { Past, type ThreadLine } from "./Past";
import { useTurns, type Reply } from "./useTurns";
import { speakThen, spokenAnswer, useMicLevel } from "./useVoice";

export interface TalkCustomer {
  ref: string;
  site: EditionId;
  no: number;
  name: string;
}

export function Conversation({
  customer = null,
  site = null,
  many,
  head,
  actions,
  lines = [],
  needs,
  tips,
  groups,
  center,
  caption,
  dialLabel,
  sideTitle,
  sideNote,
  side,
}: {
  /** الزبون المفتوح (null في الصفحة الأولى). */
  customer?: TalkCustomer | null;
  /** الموقع المفتوح حين لا زبون مفتوح. */
  site?: EditionId | null;
  /** أكثر من موقع موصول: يُذكر اسم الموقع بجانب الزبون. */
  many: boolean;
  head: ReactNode;
  actions?: ReactNode;
  lines?: readonly ThreadLine[];
  /** الصفحة الأولى: من يحتاجك اليوم. */
  needs?: readonly Attention[];
  tips: readonly string[];
  groups: readonly DialGroup[];
  center: string;
  caption: string;
  dialLabel: string;
  sideTitle: string;
  sideNote: string;
  side?: ReactNode;
}) {
  const router = useRouter();
  const here = customer?.ref ?? null;
  const [text, setText] = useState("");
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const [pulse, setPulse] = useState(0);
  const [openGroup, setOpenGroup] = useState<number | null>(null);
  const [overGroup, setOverGroup] = useState<number | null>(null);
  const [sideOpen, setSideOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const closer = useRef<HTMLButtonElement>(null);
  /** الدور الحالي بدأ بالصوت: يُنطق جوابه ويُسمع الرد عليه. */
  const spoken = useRef(false);
  const hush = useRef<(() => void) | null>(null);

  // ── الصوت ──
  const supported = useSpeechSupported();
  const { state: speech, transcript, error: speechError, start: startSpeech, stop: stopSpeech, reset: resetSpeech } = useSpeechRecognition("ar-LB");
  const listening = speech === "listening";
  const level = useMicLevel(listening, transcript);
  const meter = useRef<HTMLSpanElement>(null);

  const listen = useCallback(() => {
    hush.current?.();
    spoken.current = true;
    startSpeech();
  }, [startSpeech]);

  const onReply = useCallback(
    (reply: Reply) => {
      if (reply.kind === "done") {
        setFresh(new Set(reply.customers.find((c) => c.ref === here)?.dial.on ?? []));
        setPulse((n) => n + 1);
      }
      if (!spoken.current) return;
      const answerable = reply.kind === "plan" && !reply.mustClick;
      hush.current = speakThen(reply.kind === "error" ? reply.message : reply.speech, () => {
        if (answerable) listen();
        else spoken.current = false;
      });
    },
    [here, listen],
  );

  const ctx = useMemo<ConsoleContext>(() => ({ current: here, site }), [here, site]);
  const { turns, send, approve, cancel, patch } = useTurns(ctx, onReply);
  const live = turns.at(-1);
  const plan = live && !live.closed && live.reply?.kind === "plan" ? live.reply : null;
  const pending = plan?.customers.find((c) => c.ref === here)?.dial;

  const submit = useCallback(
    (raw: string, at?: ConsoleContext) => {
      setText("");
      send(raw, at);
    },
    [send],
  );

  // نص نهائي من الميكروفون: جواب على خطة معروضة، أو أمر جديد
  const heard = useRef<(said: string) => void>(() => undefined);
  useEffect(() => {
    heard.current = (said) => {
      if (live && plan && !plan.mustClick) {
        const answer = spokenAnswer(said);
        if (answer === "yes") return approve(live);
        if (answer === "no") {
          spoken.current = false;
          return cancel(live);
        }
      }
      submit(said);
    };
  });
  useEffect(() => {
    if (speech !== "done" || !transcript) return;
    const id = setTimeout(() => {
      resetSpeech();
      heard.current(transcript);
    }, 0);
    return () => clearTimeout(id);
  }, [speech, transcript, resetSpeech]);
  useEffect(() => () => hush.current?.(), []);

  // عدّاد الصوت بجانب الميكروفون: يعمل أثناء الاستماع فقط
  useEffect(() => {
    const bars = meter.current ? Array.from(meter.current.children) : [];
    if (!listening || bars.length === 0) return;
    let frame = 0;
    const step = (now: number) => {
      const v = level.current ?? 0;
      bars.forEach((el, i) => {
        (el as HTMLElement).style.transform = `scaleY(${Math.max(0.12, v * (0.4 + 0.8 * Math.abs(Math.sin(i * 1.3 + now / 130)))).toFixed(3)})`;
      });
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      bars.forEach((el) => ((el as HTMLElement).style.transform = ""));
    };
  }, [listening, level]);

  // محادثة الزبون مرسومة من الأسفل (CSS) فآخرها ظاهر بلا تمرير؛ هنا فقط: من صعد يقرأ القديم يعود إلى جوابه الجديد
  useEffect(() => {
    const el = scroller.current;
    if (el && turns.length > 0) el.scrollTo({ top: here ? 0 : el.scrollHeight });
  }, [turns, here]);

  // «/» من أي مكان ينقلك إلى شريط الكلام
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(?:INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
      if (e.key !== "/" || typing || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      input.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function showSide(open: boolean) {
    setSideOpen(open);
    requestAnimationFrame(() => (open ? closer : opener).current?.focus());
  }

  // ما نُفّذ ووصل إلى الخيط من الخادم لا يُعرض مرتين (يبقى هنا ما يخص زبوناً آخر)
  const known = useMemo(() => new Set(lines.map((e) => e.id)), [lines]);
  const shown = turns.filter((t) => !(t.reply?.kind === "done" && t.reply.failed.length === 0 && t.reply.customers.every((c) => c.entryIds.some((id) => known.has(id)))));
  const messages = useMemo(() => {
    const map = new Map<string, NonNullable<DoneReply["customers"][number]["whatsapp"]>>();
    for (const t of turns) if (t.reply?.kind === "done") for (const c of t.reply.customers) if (c.whatsapp) for (const id of c.entryIds) map.set(id, c.whatsapp);
    return map;
  }, [turns]);

  function pick(item: DialItem) {
    if (item.href) return router.push(item.href);
    setSideOpen(false);
    submit(`${item.on ? "اقفل" : "ضيف"} ميزة ${item.label}`);
  }

  const handlers: TurnHandlers = {
    here,
    many,
    onApprove: approve,
    onCancel: cancel,
    onSay: (say, t) => submit(say, t.ctx),
    onNoted: (t, noted) => patch(t.id, { noted }),
    onEdit: (t) => {
      setText(t.said);
      input.current?.focus();
    },
  };

  return (
    <div className="kx-talk">
      <div className="kx-chat">
        <header className="kx-head">
          {head}
          <div className="kx-acts">
            {actions}
            <button ref={opener} type="button" className="kx-btn sm kx-only-narrow" onClick={() => showSide(true)} aria-expanded={sideOpen}>
              <KxIcon name="dial" />
              <span className="kx-hide-sm">{sideTitle}</span>
              <span className="kx-only-sm">{customer ? caption : `${center} ${caption}`}</span>
            </button>
          </div>
        </header>

        <div ref={scroller} className={customer ? "kx-thread end" : "kx-thread"}>
          <div className="kx-lines" role="log" aria-label={customer ? `محادثة ${customer.name}` : "غرفة التحكم"}>
            {needs ? <Needs items={needs} many={many} onSay={submit} /> : null}
            {customer && lines.length === 0 && shown.length === 0 ? (
              <div className="kx-empty mid">
                <b>لم تغيّر شيئاً عند {customer.name} بعد</b>
                <p>قل ما تريد، أو اضغط أي علامة في القرص لإضافتها أو قفلها.</p>
              </div>
            ) : null}
            {lines.map((e, i) => (
              <Past key={e.id} line={e} day={e.day !== lines[i - 1]?.day ? e.day : null} whatsapp={messages.get(e.id) ?? null} onUndo={e.latest && customer ? () => submit("تراجع عن آخر تغيير") : null} />
            ))}
            {shown.map((t) => <TurnView key={t.id} turn={t} active={t === live} {...handlers} />)}
          </div>
        </div>

        <form
          className="kx-say"
          onSubmit={(e) => {
            e.preventDefault();
            spoken.current = false;
            hush.current?.();
            submit(text);
          }}
        >
          <div className="kx-tips" role="group" aria-label="أمثلة جاهزة">
            {tips.map((tip) => (
              <button
                key={tip}
                type="button"
                onClick={() => {
                  // المثال المنتهي بنقاط يحتاج تكملة منك؛ غيره يُعاين فوراً
                  if (!tip.endsWith("…")) return submit(tip);
                  setText(`${tip.slice(0, -1).trim()} `);
                  input.current?.focus();
                }}
              >
                {tip}
              </button>
            ))}
          </div>
          <div className="kx-box">
            {supported ? (
              <>
                <button type="button" className="kx-mic" aria-pressed={listening} aria-label={listening ? "أوقف الاستماع" : "تكلّم"} title={listening ? "أوقف الاستماع" : "تكلّم"} onClick={listening ? stopSpeech : listen}>
                  <KxIcon name="mic" />
                </button>
                <span ref={meter} className="kx-meter" aria-hidden="true">
                  {Array.from({ length: 9 }, (_, i) => <i key={i} />)}
                </span>
              </>
            ) : null}
            <input
              ref={input}
              value={listening ? transcript : text}
              onChange={(e) => setText(e.target.value)}
              readOnly={listening}
              placeholder={listening ? "أستمع…" : customer ? `${supported ? "تكلّم أو اكتب" : "اكتب"} ما تريد تغييره عند ${customer.name}…` : "قل مثلاً: زبون رقم 1 ضيف المحاسبة"}
              aria-label="الأمر"
              autoComplete="off"
              enterKeyHint="send"
              maxLength={500}
            />
            <button className="kx-btn bare" aria-label="أرسل" disabled={!text.trim() || listening}>
              <KxIcon name="send" />
            </button>
          </div>
          {speech === "error" && speechError ? <p role="alert" className="kx-heard">{speechError}</p> : null}
        </form>
      </div>

      {sideOpen ? <button type="button" className="kx-scrim kx-only-narrow" aria-label="أغلق اللوح" onClick={() => showSide(false)} /> : null}
      <aside className={sideOpen ? "kx-side open" : "kx-side"} aria-label={sideTitle} onKeyDown={(e) => (e.key === "Escape" && sideOpen ? showSide(false) : undefined)}>
        <div className="top">
          <h2>{sideTitle}</h2>
          <small>{sideNote}</small>
          <button ref={closer} type="button" className="kx-btn bare sm kx-only-narrow" onClick={() => showSide(false)} aria-label="أغلق">
            <KxIcon name="close" />
          </button>
        </div>
        <div className="kx-dial">
          <Dial groups={groups} center={center} caption={caption} label={dialLabel} pending={pending} fresh={fresh} listening={listening} level={level} focus={overGroup ?? openGroup} onPick={pick} pulse={pulse} />
          <div className="kx-groups">
            {groups.map((g, i) =>
              g.items.length === 0 ? null : (
                <Group
                  key={g.title}
                  group={g}
                  open={openGroup === i}
                  hot={pending ? g.items.some((x) => [...pending.on, ...pending.off].some((id) => id === x.id)) : false}
                  onToggle={() => setOpenGroup(openGroup === i ? null : i)}
                  onOver={(over) => setOverGroup(over ? i : null)}
                  onPick={pick}
                />
              ),
            )}
          </div>
        </div>
        {side}
      </aside>
    </div>
  );
}

/** قسم تحت القرص: عدده، وبالضغط عناصره (ميزات بزر أضف/اقفل، أو زبائن بروابطهم). */
function Group({ group: g, open, hot, onToggle, onOver, onPick }: { group: DialGroup; open: boolean; hot: boolean; onToggle: () => void; onOver: (over: boolean) => void; onPick: (item: DialItem) => void }) {
  const links = g.items.some((x) => x.href);
  return (
    <>
      <button type="button" className={hot ? "hot" : undefined} aria-expanded={open} onClick={onToggle} onPointerEnter={() => onOver(true)} onPointerLeave={() => onOver(false)}>
        {g.title}
        <span className="num">{links ? g.items.length : `${g.items.filter((x) => x.on).length}/${g.items.length}`}</span>
      </button>
      {open ? (
        <ul className="open">
          {g.items.map((x) => (
            <li key={x.id} className={x.on ? "kx-feat" : "kx-feat off"}>
              {x.href ? (
                <Link href={x.href}>{x.label}</Link>
              ) : (
                <>
                  <span>{x.label}</span>
                  <button type="button" className="kx-link" onClick={() => onPick(x)} aria-label={`${x.on ? "اقفل" : "أضف"} ${x.label}`}>{x.on ? "اقفل" : "أضف"}</button>
                </>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
