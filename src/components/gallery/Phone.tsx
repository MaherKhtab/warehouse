"use client";
// هاتف يعرض شاشات النظام ببضاعة المهنة. كل مشهد كامل من أول رسم، والحركة تكشفه فوق ذلك (gallery-motion.css):
// بلا جافاسكربت، أو لمن أوقف الحركة، يظهر المشهد تاماً ساكناً.
import type { CSSProperties, ReactNode } from "react";
import { Icon, type IconName } from "@/components/shell/icons";
import type { Scene, ShownField } from "@/core/trade-story";

const TABS: readonly { icon: IconName; label: string; of: readonly Scene["kind"][] }[] = [
  { icon: "dashboard", label: "الرئيسية", of: [] },
  { icon: "scan", label: "سجّل حركة", of: ["doc", "lots"] },
  { icon: "catalog", label: "الأصناف", of: ["form", "search"] },
  { icon: "report", label: "التقارير", of: ["low"] },
  { icon: "menu", label: "المزيد", of: [] },
];
const n = (x: number) => x.toLocaleString("en-US", { maximumFractionDigits: 2 });
const days = (d: number) => (d <= 10 ? `${d} أيام` : `${d} يوماً`);
/** تأخير الظهور بالمللي ثانية. */
const at = (ms: number, more?: CSSProperties) => ({ "--at": `${ms}ms`, ...more }) as CSSProperties;

function FieldRow({ f, ms, first, tight }: { f: ShownField; ms: number; first?: boolean; tight?: boolean }) {
  return (
    <div className={f.opened ? "g-open" : first ? "" : "g-in"} style={at(f.opened ? ms + 260 : ms)}>
      <p className="flex items-baseline gap-1 text-[10.5px] font-medium text-ink-600">{f.label}{f.required ? <span className="text-rose-600">*</span> : null}</p>
      <p className={`${tight ? "h-[28px]" : "h-[33px]"} mt-1 flex items-center gap-2 rounded-[9px] border bg-canvas/70 px-2.5 text-[12px] text-ink-900 ${f.opened ? "border-gold" : "border-ink-300/60"}`}>
        {f.checked ? <span className="grid size-4 shrink-0 place-items-center rounded-[4px] bg-gold text-night"><Icon name="check" className="size-3" strokeWidth={3.2} /></span> : null}
        <span data-clip className="g-type truncate" style={at((f.opened ? ms + 420 : ms) + 90)}><bdi>{f.value}</bdi></span>
        {f.unit ? <span className="ms-auto shrink-0 text-[10.5px] text-ink-500">{f.unit}</span> : null}
      </p>
    </div>
  );
}

const Done = ({ button, done, ms }: { button: string; done: string; ms: number }) => (
  <div className="relative mt-3.5">
    <p className="g-press rounded-[10px] bg-gold py-2.5 text-center text-[12.5px] font-semibold text-night" style={at(ms)}>{button}</p>
    <span className="g-tap" style={at(ms - 180)} />
    <p className="g-toast mt-2.5 flex items-center justify-center gap-1.5 text-[11.5px] font-medium text-emerald-700" style={at(ms + 380)}><Icon name="check" className="size-3.5" strokeWidth={3} />{done}</p>
  </div>
);

function Body({ scene }: { scene: Scene }): ReactNode {
  if (scene.kind === "form") {
    const step = 420;
    return (
      <>
        <div className="space-y-2.5">{scene.fields.map((f, i) => <FieldRow key={f.key} f={f} ms={160 + i * step} first={i === 0} />)}</div>
        <Done button={scene.button} done={scene.done} ms={760 + scene.fields.length * step} />
      </>
    );
  }
  if (scene.kind === "search")
    return (
      <>
        <p className="flex h-10 items-center gap-2 rounded-[11px] border border-brand-500 bg-canvas/70 px-3 text-[13px] text-ink-900">
          <Icon name="search" className="size-4 shrink-0 text-ink-500" />
          <span className="g-type" style={at(260, { "--for": "900ms" } as CSSProperties)}>{scene.query}</span>
        </p>
        <ul className="mt-3 space-y-2.5">
          {scene.rows.map((r, i) => (
            <li key={r.name} className="g-in rounded-[12px] bg-canvas/70 px-3 py-3" style={at(1250 + i * 130)}>
              <p className="text-[13px] font-semibold leading-snug text-ink-900">{r.name}</p>
              {r.facts.length ? <p className="mt-1.5 flex flex-wrap gap-1">{r.facts.map((x) => <bdi key={x} className="rounded-[5px] bg-ink-900/[0.07] px-1.5 py-0.5 text-[10.5px] text-ink-700">{x}</bdi>)}</p> : null}
              <p className="mt-2.5 flex items-baseline justify-between">
                <span className="text-[13px] font-semibold text-gold">{n(r.price)} <span className="text-[10.5px] font-normal">ل.س</span></span>
                <span className={`text-[12px] font-semibold ${r.qty < 3 ? "text-amber-700" : "text-emerald-700"}`}>عندك {n(r.qty)} {r.unit}</span>
              </p>
            </li>
          ))}
        </ul>
      </>
    );
  if (scene.kind === "doc") {
    const step = 380;
    const end = 480 + scene.fields.length * step;
    const tight = scene.fields.length > 4;
    return (
      <>
        <div className="mb-3 flex items-center gap-2.5 rounded-[12px] bg-canvas/70 px-3 py-2.5">
          <p className="min-w-0 flex-1 text-[12.5px] font-semibold leading-snug text-ink-900">{scene.item}</p>
          <p className="shrink-0 text-[12px] font-semibold text-gold">{scene.qty}</p>
        </div>
        <div className={tight ? "space-y-1.5" : "space-y-2.5"}>{scene.fields.map((f, i) => <FieldRow key={f.key} f={f} ms={160 + i * step} tight={tight} />)}</div>
        <Done button={scene.button} done={scene.done} ms={end} />
        {scene.left ? (
          <div className="mt-2.5 flex items-center justify-between border-t border-ink-900/10 pt-2.5 text-[11.5px] text-ink-600">
            المتاح للبيع
            <span className="flex items-baseline gap-2.5">
              <span>كان {n(scene.left.from)}</span>
              <span className="g-in text-[13px] font-bold text-emerald-700" style={at(end + 560)}>صار {n(scene.left.to)}</span>
            </span>
          </div>
        ) : null}
      </>
    );
  }
  if (scene.kind === "lots")
    return (
      <>
        <div className="rounded-[12px] bg-canvas/70 px-3 py-3">
          <p className="text-[13px] font-semibold text-ink-900">{scene.item}</p>
          <p className="mt-1 flex justify-between text-[11.5px] text-ink-600"><span>{scene.customer}</span><span className="font-semibold text-gold">المطلوب {scene.need}</span></p>
        </div>
        <p className="mt-4 mb-2 text-[11.5px] font-medium text-ink-600">الأقرب انتهاءً أولاً</p>
        <ol className="space-y-2.5">
          {scene.lots.map((l, i) => (
            <li key={l.code} className={`g-in rounded-[12px] border px-3 py-3 ${l.take ? "border-gold bg-canvas/70" : "border-ink-300/40"}`} style={at(420 + i * 320)}>
              <p className="flex items-baseline justify-between"><bdi className="text-[13px] font-semibold text-ink-900">{l.code}</bdi><span className={`text-[11px] ${l.days <= 20 ? "text-amber-700" : "text-ink-600"}`}>تنتهي بعد {days(l.days)}</span></p>
              <p className="mt-2 flex items-baseline justify-between text-[11.5px] text-ink-600"><span>في المخزن {l.have}</span><span className={l.take ? "font-bold text-gold" : ""}>{l.take ? `خذ منها ${l.take}` : "تبقى لما بعد"}</span></p>
              <span aria-hidden="true" className="mt-2 block h-1 overflow-hidden rounded-full bg-ink-900/10"><span className="g-bar block h-full rounded-full bg-gold" style={at(800 + i * 320, { width: `${(l.take / l.have) * 100}%` })} /></span>
            </li>
          ))}
        </ol>
        <p className="g-toast mt-4 flex items-center justify-center gap-1.5 text-[11.5px] font-medium text-emerald-700" style={at(1900)}><Icon name="check" className="size-3.5" strokeWidth={3} />القائمة جاهزة للتحضير</p>
      </>
    );
  return (
    <ul className="space-y-2.5">
      {scene.rows.map((r, i) => (
        <li key={r.name} className="g-in rounded-[12px] bg-canvas/70 px-3 py-3" style={at(200 + i * 260)}>
          <p className="text-[13px] font-semibold leading-snug text-ink-900">{r.name}</p>
          <span aria-hidden="true" className="mt-2.5 block h-1 overflow-hidden rounded-full bg-ink-900/10"><span className="g-bar block h-full rounded-full bg-amber-500" style={at(420 + i * 260, { width: `${(r.have / r.min) * 100}%` })} /></span>
          <p className="mt-2 flex items-baseline justify-between text-[11.5px] text-ink-600">
            <span>عندك <b className="text-amber-700">{n(r.have)}</b> من حد <b className="font-semibold text-ink-800">{n(r.min)}</b></span>
            <span className="font-semibold text-gold">اطلب {n(r.order)} {r.unit}</span>
          </p>
        </li>
      ))}
    </ul>
  );
}

/** still: بلا حركة (صور الغلاف والإعلان). */
export function Phone({ scene, still = false, className = "" }: { scene: Scene; still?: boolean; className?: string }) {
  return (
    <div className={`g-phone relative h-[600px] w-[292px] shrink-0 rounded-[46px] bg-[#1b2f55] p-[9px] shadow-[0_0_0_1.5px_#3c5a8c_inset,0_40px_70px_-24px_#02060f,0_14px_28px_-14px_#02060f] ${still ? "g-still" : ""} ${className}`}>
      <div className="flex h-full flex-col overflow-hidden rounded-[37px] bg-canvas">
        <div className="flex items-center justify-between px-6 pt-3 pb-1 text-[11px] font-semibold text-ink-800" dir="ltr">
          <span>9:41</span>
          <span className="h-[19px] w-[72px] rounded-full bg-black" />
          <span className="flex items-end gap-[2px]">{[4, 6, 8, 10].map((h) => <i key={h} className="block w-[3px] rounded-[1px] bg-ink-800" style={{ height: h }} />)}</span>
        </div>
        <div className="flex-1 overflow-hidden px-3 pt-3">
          <p className="px-1 font-[family-name:var(--font-display)] text-[17px] font-bold text-ink-900">{scene.title}</p>
          <div className="mt-3 rounded-[18px] bg-paper p-3"><Body scene={scene} /></div>
        </div>
        <ul className="grid grid-cols-5 border-t border-ink-900/8 bg-paper/80 px-1 pt-2 pb-3.5">
          {TABS.map((t) => {
            const on = t.of.includes(scene.kind);
            return (
              <li key={t.label} className={`flex flex-col items-center gap-0.5 text-[9px] ${on ? "text-brand-600" : "text-ink-500"}`}>
                <span className={`grid h-6 w-10 place-items-center rounded-full ${on ? "bg-brand-500/15" : ""}`}><Icon name={t.icon} className="size-[15px]" /></span>
                {t.label}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

/** شريطا كايروس المنسابان من الشعار، خلف الهاتف. */
export function Ribbons({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 640 640" fill="none" aria-hidden="true" className={`pointer-events-none ${className}`}>
      <defs>
        <linearGradient id="rb-gold" x1="0" y1="640" x2="640" y2="0" gradientUnits="userSpaceOnUse"><stop stopColor="#b07e4e" stopOpacity="0" /><stop offset=".3" stopColor="#b07e4e" stopOpacity="0" /><stop offset=".62" stopColor="#ddb071" /><stop offset="1" stopColor="#f6dfa9" /></linearGradient>
        <linearGradient id="rb-blue" x1="0" y1="640" x2="640" y2="0" gradientUnits="userSpaceOnUse"><stop stopColor="#2a78b5" stopOpacity="0" /><stop offset=".32" stopColor="#2a78b5" stopOpacity="0" /><stop offset=".62" stopColor="#2f86bd" /><stop offset="1" stopColor="#7be3ef" /></linearGradient>
      </defs>
      <path fill="url(#rb-blue)" d="M60 560C190 500 250 370 340 290S540 150 588 10C572 140 490 240 392 318S200 540 60 560Z" />
      <path fill="url(#rb-gold)" d="M90 600C230 560 290 430 380 350S580 220 640 70C620 200 530 290 424 372S230 610 90 600Z" />
    </svg>
  );
}
