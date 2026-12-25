"use client";
// بطاقات المحادثة: الخطة التي تنتظر موافقتك، والجواب، وما لم يُفهم، وما نُفّذ.
// تُستعمل في المحادثة نفسها وفي نافذة الأزرار الجاهزة، فيرى المالك البطاقة ذاتها أينما ضغط.
import Link from "next/link";
import { useTransition } from "react";
import type { AnswerReply, DoneReply, DoubtReply, PlanReply } from "@/core/services/console";
import { consoleRequestAction } from "@/server/actions/console";
import { KxIcon } from "./icons";
import { customerHref } from "./links";
import type { Turn } from "./useTurns";

export interface TurnHandlers {
  /** الزبون المفتوح: لا يُكرَّر اسمه في بطاقته. */
  readonly here: string | null;
  /** أكثر من موقع موصول: يُذكر الموقع بجانب الاسم. */
  readonly many: boolean;
  readonly onApprove: (turn: Turn) => void;
  readonly onCancel: (turn: Turn) => void;
  readonly onSay: (text: string, turn: Turn) => void;
  readonly onNoted: (turn: Turn, message: string) => void;
  /** «عدّل الطلب»: يعيد الجملة إلى شريط الكتابة (حيث يوجد شريط). */
  readonly onEdit?: (turn: Turn) => void;
}

export function TurnView({ turn: t, active, ...h }: { turn: Turn; active: boolean } & TurnHandlers) {
  return (
    <>
      <div className={`kx-me kx-new ${active ? "" : "past"}`}>{t.said}</div>
      <ReplyCard turn={t} {...h} />
    </>
  );
}

export function ReplyCard({ turn: t, ...h }: { turn: Turn } & TurnHandlers) {
  const r = t.reply;
  if (!r) return <div className="kx-sys kx-new" aria-busy="true">أقرأ…</div>;
  if (t.closed) return <div className="kx-sys">{t.closed === "cancelled" ? "أُلغي، ولم يتغيّر شيء." : "لم يُنفَّذ: طلبت شيئاً آخر."}</div>;
  switch (r.kind) {
    case "plan":
      return <PlanCard turn={t} plan={r} {...h} />;
    case "done":
      return <Done reply={r} here={h.here} />;
    case "answer":
      return <Answer reply={r} many={h.many} />;
    case "nothing":
      return (
        <div className="kx-sys kx-new">
          <div>
            {r.lines.map((l) => <p key={l}>{l}.</p>)}
            <p className="kx-dim">لم يتغيّر شيء.</p>
          </div>
        </div>
      );
    case "error":
      return <div className="kx-sys kx-new bad" role="alert">{r.message}</div>;
    case "doubt":
      return (
        <div className="kx-card kx-new">
          <DoubtList turn={t} doubts={r.doubts} {...h} />
          {r.notes.map((n) => <p key={n} className="kx-dim">{n}</p>)}
        </div>
      );
  }
}

function PlanCard({ turn: t, plan: p, ...h }: { turn: Turn; plan: PlanReply } & TurnHandlers) {
  const multi = p.customers.length > 1;
  const work = p.customers.reduce((n, c) => n + c.items.length, 0);
  return (
    <section className="kx-plan kx-new" aria-label={p.title}>
      <h2>{p.title}</h2>
      {p.changed ? <p className="kx-says warn">تغيّر شيء عند الزبون منذ عُرضت عليك الخطة، فلم تُنفَّذ. راجع هذه الخطة الجديدة ثم وافق.</p> : null}
      {p.customers.map((c) => (
        <div key={c.ref}>
          {multi || c.ref !== h.here ? (
            <p className="who">
              <span className="kx-no">{c.no}</span>
              {c.name}
              {h.many ? <span className="kx-tag">{c.siteName}</span> : null}
            </p>
          ) : null}
          {c.items.map((i) => (
            <div key={`${i.tone}-${i.title}`} className="kx-op">
              <span className={`kx-seal ${i.tone}`}>
                <KxIcon name={i.tone === "add" ? "plus" : i.tone === "remove" ? "minus" : i.tone === "billing" ? "card" : "edit"} />
              </span>
              <div>
                {i.title}
                {i.detail ? <small>{i.detail}</small> : null}
              </div>
              {i.group ? <span className="kx-tag gold">{i.group}</span> : null}
            </div>
          ))}
          {c.warnings.length ? <div className="kx-says warn">{c.warnings.map((w) => <p key={w}>{w}</p>)}</div> : null}
          {c.already.length || c.refused.length ? <div className="kx-says">{[...c.refused, ...c.already].map((l) => <p key={l}>{l}</p>)}</div> : null}
          {c.toDraft ? <p className="kx-says">عنده مسودة مفتوحة: يُضاف التغيير إليها، ولا يصله حتى تنشرها.</p> : null}
        </div>
      ))}
      {p.doubts.length || p.notes.length ? (
        <div className="kx-says">
          {p.notes.map((n) => <p key={n}>{n}</p>)}
          <DoubtList turn={t} doubts={p.doubts} {...h} />
        </div>
      ) : null}
      <div className="kx-foot">
        <button type="button" className="kx-btn gold" disabled={t.busy} onClick={() => h.onApprove(t)}>
          <KxIcon name="check" strokeWidth={2.4} />
          {t.busy ? "ينفّذ…" : work > 1 ? "نفّذ الكل" : "نفّذ"}
        </button>
        {h.onEdit ? <button type="button" className="kx-btn" disabled={t.busy} onClick={() => h.onEdit?.(t)}>عدّل الطلب</button> : null}
        <button type="button" className="kx-btn bare" disabled={t.busy} onClick={() => h.onCancel(t)}>إلغاء</button>
      </div>
    </section>
  );
}

/** ما لم يُفهم أو يحتمل معنيين: جمل مصحّحة جاهزة، وميزة غير موجودة تُسجَّل طلباً. */
function DoubtList({ turn: t, doubts, ...h }: { turn: Turn; doubts: DoubtReply["doubts"] } & TurnHandlers) {
  const [pending, start] = useTransition();
  return doubts.map((d) => {
    const wish = d.request && d.request.refs.length > 0 ? d.request : null;
    return (
      <div key={d.text} className="kx-doubt">
        <p>{d.text}</p>
        {d.fixes.length || wish ? (
          <div className="kx-picks">
            {d.fixes.map((f) => <button key={f.label} type="button" className="kx-btn sm" onClick={() => h.onSay(f.say, t)}>{f.label}</button>)}
            {wish && t.noted ? <span className="kx-tag ok" role="status">{t.noted}</span> : null}
            {wish && !t.noted ? (
              <button
                type="button"
                className="kx-btn sm gold"
                disabled={pending}
                onClick={() => start(async () => h.onNoted(t, (await consoleRequestAction(wish.refs, wish.title, t.said)).message))}
              >
                <KxIcon name="wish" />
                {pending ? "يُسجَّل…" : "سجّله في دفتر الطلبات"}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  });
}

export function WhatsAppLink({ link }: { link: { href: string; hasNumber: boolean } }) {
  return (
    <a className="kx-link" href={link.href} target="_blank" rel="noopener noreferrer" title={link.hasNumber ? "يفتح محادثته برسالة جاهزة، وترسلها أنت" : "رقمه غير محفوظ: تختار جهة الاتصال بنفسك"}>
      رسالة واتساب للزبون
    </a>
  );
}

function Done({ reply: r, here }: { reply: DoneReply; here: string | null }) {
  return (
    <>
      {r.customers.map((c) => (
        <div key={c.ref} className="kx-sys kx-new">
          <span className="kx-seal"><KxIcon name="check" /></span>
          <div>
            {c.message}
            {c.whatsapp || c.ref !== here ? (
              <div className="more">
                {c.whatsapp ? <WhatsAppLink link={c.whatsapp} /> : null}
                {c.ref !== here ? <Link className="kx-link" href={customerHref(c.ref, c.no)}>افتح محادثته</Link> : null}
              </div>
            ) : null}
          </div>
        </div>
      ))}
      {r.failed.map((f) => (
        <div key={f.no} className="kx-sys kx-new bad" role="alert">لم يُنفَّذ عند {f.no} — {f.name}: {f.message}.</div>
      ))}
    </>
  );
}

function Answer({ reply: r, many }: { reply: AnswerReply; many: boolean }) {
  return (
    <section className="kx-card kx-new" aria-label={r.title}>
      <h2>{r.title}</h2>
      {r.lines.length ? <ul className="say">{r.lines.map((l) => <li key={l}>{l}</li>)}</ul> : null}
      {r.rows.length ? (
        <div>
          {r.rows.map((x, i) => (
            <Link key={`${x.ref}-${i}`} href={customerHref(x.ref, x.no)} className="kx-row">
              <span className="kx-no">{x.no}</span>
              <div>
                <b>{x.name}</b>
                {many ? <span className="kx-tag">{x.siteName}</span> : null}
              </div>
              <span className="d">{x.detail}</span>
            </Link>
          ))}
        </div>
      ) : null}
    </section>
  );
}
