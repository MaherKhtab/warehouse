"use client";
// «القرص»: نظام الزبون قرص ساعة. كل علامة ميزة حقيقية (مضيئة = مفعّلة)، والعقرب يذهب إلى ما سيتغيّر قبل الموافقة،
// والموجة الداخلية تتحرك بمستوى صوتك الفعلي وأنت تتكلم. كل حركة لها بداية ونهاية: لا شيء يعمل والقرص ساكن.
// الحركة بـ transform وopacity فقط (Web Animations). مع تقليل الحركة: الصورة نفسها، ساكنة وصحيحة.
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { DIAL, dialTicks, shortestTurn, visitOrder } from "@/core/console/dial";

export interface DialItem {
  id: string;
  label: string;
  on: boolean;
  /** السطر تحت الاسم عند المرور: «مفعّلة»، أو موعد انتهائها، أو حالة الزبون. */
  note?: string;
  /** لقرص الزبائن: لون الحالة بدل المضيء/المطفأ. */
  tone?: "warn" | "bad";
  /** لقرص الزبائن: الضغط يفتح محادثته. */
  href?: string;
}

export interface DialGroup {
  title: string;
  items: readonly DialItem[];
}

export interface DialPending {
  on: readonly string[];
  off: readonly string[];
}

const C = DIAL.size / 2;
const BARS = 72;
const OUT = "cubic-bezier(.16,1,.3,1)";
const NONE: DialPending = { on: [], off: [] };

export function Dial({
  groups,
  center,
  caption,
  label,
  pending = NONE,
  fresh,
  listening = false,
  level,
  focus = null,
  onPick,
  pulse = 0,
}: {
  groups: readonly DialGroup[];
  center: string;
  caption: string;
  /** وصف كامل لقارئ الشاشة. */
  label: string;
  pending?: DialPending;
  /** ما أُضيف للتو: يبرد من الذهبي إلى السماوي. */
  fresh?: ReadonlySet<string>;
  listening?: boolean;
  /** مستوى الصوت الحالي 0..1. */
  level?: RefObject<number>;
  /** قسم مُبرز (من القائمة تحت القرص). */
  focus?: number | null;
  onPick?: (item: DialItem) => void;
  /** يتغيّر عند نجاح التنفيذ: نبضة واحدة. */
  pulse?: number;
}) {
  const { ticks, width } = useMemo(() => dialTicks(groups.map((g) => g.items.map((i) => i.id))), [groups]);
  const items = useMemo(() => new Map(groups.flatMap((g) => g.items.map((i) => [i.id, i] as const))), [groups]);
  const [hover, setHover] = useState<DialItem | null>(null);
  const root = useRef<SVGSVGElement>(null);
  const hand = useRef<SVGGElement>(null);
  const ring = useRef<SVGCircleElement>(null);
  const waves = useRef<(SVGRectElement | null)[]>([]);
  const at = useRef(0);
  const pendingKey = `${pending.on.join()}|${pending.off.join()}`;

  // العقرب يزور ما سيتغيّر علامةً علامة، فتضيء كل واحدة حين يصلها
  useEffect(() => {
    const el = hand.current;
    const svg = root.current;
    if (!el || !svg) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let alive = true;
    const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    const turn = async (to: number, ms: number) => {
      const from = at.current;
      at.current = to;
      el.animate([{ transform: `rotate(${from}deg)` }, { transform: `rotate(${to}deg)` }], { duration: still ? 0 : ms, easing: OUT, fill: "forwards" });
      await wait(still ? 0 : ms * 0.7);
    };
    const ids = [...pending.on, ...pending.off];
    const angle = new Map(ticks.map((t) => [t.id, t.angle]));
    const reveal = (id: string) => {
      const mark = svg.querySelector<SVGElement>(`[data-id="${CSS.escape(id)}"] .mark`);
      const add = mark?.classList.contains("add");
      mark?.animate(
        add ? [{ opacity: 0, transform: "scaleY(.05)" }, { opacity: 1, transform: "scaleY(1.1)", offset: 0.6 }, { opacity: 1, transform: "scaleY(1)" }] : [{ opacity: 0 }, { opacity: 1 }],
        { duration: still ? 0 : 420, easing: OUT, fill: "forwards" },
      );
    };
    void (async () => {
      if (ids.length === 0) {
        if (at.current % 360 !== 0) await turn(shortestTurn(at.current, 0), 700);
        return;
      }
      // أكثر من 8: كلها معاً، فلا ينتظر المالك العقرب
      const order = visitOrder(at.current, ids.map((id) => angle.get(id) ?? 0));
      const byAngle = [...ids].sort((a, b) => order.indexOf(angle.get(a) ?? 0) - order.indexOf(angle.get(b) ?? 0));
      if (ids.length > 8) {
        await turn(shortestTurn(at.current, angle.get(byAngle[0] as string) ?? 0), 600);
        if (alive) byAngle.forEach((id, i) => setTimeout(() => alive && reveal(id), still ? 0 : i * 28));
        return;
      }
      for (const id of byAngle) {
        if (!alive) return;
        await turn(shortestTurn(at.current, angle.get(id) ?? 0), 640);
        if (!alive) return;
        reveal(id);
        await wait(still ? 0 : 150);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- المفتاح النصي يمثل محتوى pending
  }, [pendingKey, ticks]);

  useEffect(() => {
    if (!pulse || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    ring.current?.animate([{ opacity: 0.9, transform: "scale(.72)" }, { opacity: 0, transform: "scale(1.06)" }], { duration: 780, easing: OUT });
  }, [pulse]);

  // الموجة: تعمل أثناء الاستماع فقط، وتتوقف حين تهدأ
  useEffect(() => {
    if (!listening || !level) return;
    const bars = waves.current;
    let frame = 0;
    let shown = 0;
    const step = (now: number) => {
      const target = level.current ?? 0;
      shown += (target - shown) * (target > shown ? 0.38 : 0.14);
      for (let i = 0; i < bars.length; i++) {
        const bar = bars[i];
        if (bar) bar.style.transform = `scaleY(${(shown * (0.35 + 0.65 * Math.abs(Math.sin(i * 0.9 + now / 210)))).toFixed(3)})`;
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      for (const bar of bars) if (bar) bar.style.transform = "scaleY(0)";
    };
  }, [listening, level]);

  const mid = `${C}px ${C}px`;
  return (
    <div className="kx-face">
      <svg ref={root} viewBox={`0 0 ${DIAL.size} ${DIAL.size}`} role="img" aria-label={label}>
        <circle cx={C} cy={C} r={DIAL.wave} fill="none" stroke="rgb(133 215 223 / 0.16)" />
        <g aria-hidden="true">
          {Array.from({ length: BARS }, (_, i) => (
            <g key={i} transform={`rotate(${i * (360 / BARS)} ${C} ${C})`}>
              <rect ref={(n) => { waves.current[i] = n; }} x={C - 1.2} y={C - DIAL.wave} width={2.4} height={20} rx={1.2} fill="#85d7df" style={{ transformOrigin: `${C}px ${C - DIAL.wave}px`, transform: "scaleY(0)" }} />
            </g>
          ))}
        </g>
        {ticks.map((t) => {
          const item = items.get(t.id) as DialItem;
          const adds = pending.on.includes(t.id);
          const cuts = pending.off.includes(t.id);
          const cls = ["kx-tick", item.on ? "" : "off", item.tone ?? "", focus !== null && focus !== t.group ? "dim" : "", fresh?.has(t.id) ? "fresh" : ""].filter(Boolean).join(" ");
          return (
            <g
              key={t.id}
              className={cls}
              data-id={t.id}
              data-pick={onPick ? "" : undefined}
              transform={`rotate(${t.angle} ${C} ${C})`}
              onPointerEnter={() => setHover(item)}
              onPointerLeave={() => setHover(null)}
              onClick={onPick ? () => onPick(item) : undefined}
            >
              <title>{item.note ? `${item.label}: ${item.note}` : item.label}</title>
              {/* مساحة لمس أوسع من العلامة نفسها */}
              <rect x={C - width / 2 - 2} y={C - DIAL.outer - 6} width={width + 4} height={DIAL.outer - DIAL.inner + 10} fill="transparent" />
              <rect className="base" x={C - width / 2} y={C - DIAL.outer} width={width} height={DIAL.outer - DIAL.inner} rx={Math.min(5, width / 2)} />
              {adds ? <rect className="mark add" x={C - width / 2 - 0.7} y={C - DIAL.outer - DIAL.reach} width={width + 1.4} height={DIAL.outer - DIAL.inner + DIAL.reach} rx={Math.min(5.5, width / 2)} /> : null}
              {cuts ? <rect className="mark cut" x={C - width / 2} y={C - DIAL.outer} width={width} height={DIAL.outer - DIAL.inner} rx={Math.min(5, width / 2)} /> : null}
            </g>
          );
        })}
        <circle ref={ring} cx={C} cy={C} r={158} fill="none" stroke="#f1c682" strokeWidth={2} opacity={0} style={{ transformOrigin: mid }} />
        <g ref={hand} style={{ transformOrigin: mid }} aria-hidden="true">
          <path d={`M${C - 2.2} ${C - 62}L${C} ${C - 111}L${C + 2.2} ${C - 62}Z`} fill="#f1c682" />
          <circle cx={C} cy={C - 62} r={4} fill="#f1c682" />
        </g>
      </svg>
      <div className="kx-hub" aria-hidden="true">
        {hover ? (
          <>
            <span className="name">{hover.label}</span>
            {hover.note ? <span>{hover.note}</span> : null}
          </>
        ) : (
          <>
            <b>{center}</b>
            <span>{caption}</span>
          </>
        )}
      </div>
    </div>
  );
}
