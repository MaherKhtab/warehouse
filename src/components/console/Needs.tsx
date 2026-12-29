// «من يحتاجك اليوم»: تجربة تنتهي، اشتراك انتهى، زبون توقف عن العمل، ميزة مؤقتة تُقفل قريباً.
// لكل سطر أمره الجاهز (يُعرض للموافقة ككل أمر) ورسالة واتساب جاهزة ترسلها أنت.
import Link from "next/link";
import type { Attention, ConsoleContext } from "@/core/services/console";
import { customerHref } from "./links";

export function Needs({ items, many, onSay }: { items: readonly Attention[]; many: boolean; onSay: (text: string, at: ConsoleContext) => void }) {
  if (items.length === 0) {
    return (
      <div className="kx-empty mid">
        <b>لا أحد يحتاجك الآن</b>
        <p>لا تجربة ولا اشتراك ينتهي قريباً، والجميع يستعمل نظامه.</p>
      </div>
    );
  }
  return (
    <section className="kx-panel" aria-label="من يحتاجك اليوم">
      <h2>من يحتاجك اليوم</h2>
      <ul className="kx-need">
        {items.map((a, i) => {
          const { say } = a;
          return (
            <li key={`${a.ref}-${i}`}>
              <span className="kx-no">
                {a.label ?? a.no}
                <i className={a.tone === "info" ? "info" : a.tone} />
              </span>
              <div>
                <Link href={a.href ?? customerHref(a.ref, a.no)}>{a.name}</Link>
                {many || a.href ? <span className="kx-tag">{a.siteName}</span> : null}
                <p>{a.title}{a.detail ? ` · ${a.detail}` : ""}</p>
              </div>
              <div className="do">
                {say && a.action ? <button type="button" className="kx-btn sm gold" onClick={() => onSay(say, { current: a.ref })}>{a.action}</button> : null}
                {a.whatsapp ? <a className="kx-btn sm" href={a.whatsapp} target="_blank" rel="noopener noreferrer">راسله</a> : null}
                {!say ? <Link className="kx-btn sm" href={a.href ?? customerHref(a.ref, a.no)}>افتحه</Link> : null}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
