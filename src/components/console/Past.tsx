// سطر من محادثة الزبون: جملتك (إن كان الأمر بالكلام) وما نتج عنها. التواريخ تصل منسّقة من الخادم.
import { WhatsAppLink } from "./Cards";

export interface ThreadLine {
  id: string;
  /** «اليوم»، «أمس»، «18 كانون الأول». */
  day: string;
  time: string;
  /** جملتك. غائبة للتعديل اليدوي، ولنتيجة ثانية من الجملة نفسها. */
  said: string | null;
  text: string;
  details: readonly string[];
  /** مصدر التغيير حين لا جملة قبله: «الخانات»، «الاشتراك»، «تراجع». */
  label: string | null;
  billing: boolean;
  latest: boolean;
}

export function Past({ line: e, day, whatsapp, onUndo }: { line: ThreadLine; day: string | null; whatsapp: { href: string; hasNumber: boolean } | null; onUndo: (() => void) | null }) {
  return (
    <>
      {day ? <span className="kx-day">{day}</span> : null}
      {e.said ? <div className="kx-me past">{e.said}</div> : null}
      <div className="kx-sys">
        {e.label ? <span className={e.billing ? "kx-tag gold" : "kx-tag"}>{e.label}</span> : null}
        <div>
          {e.details.length > 3 ? (
            <details>
              <summary>{e.text}</summary>
              <ul>{e.details.map((d) => <li key={d}>{d}</li>)}</ul>
            </details>
          ) : (
            e.text
          )}
          <div className="more">
            <time>{e.time}</time>
            {onUndo ? <button type="button" className="kx-link" onClick={onUndo}>تراجع</button> : null}
            {whatsapp ? <WhatsAppLink link={whatsapp} /> : null}
          </div>
        </div>
      </div>
    </>
  );
}
