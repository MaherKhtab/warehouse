// «التدفّق الحيّ»: ما يدخل من اليمين يصبّ في المركز، وما يخرج يغادر يساراً — كل سماكة ورقم من بيانات حقيقية.
// المسارات والحلقة والأعمدة SVG يُرسم على الخادم (يظهر فوراً ودون JavaScript)، والعناوين HTML،
// والنقاط المتحركة وحدها على لوحة خفيفة فوقه (FlowDots).
import Link from "next/link";
import { buildPaths, laneY, ringTicks, STAGES, type FlowLane, type FlowModel, type StageId } from "@/core/flow/geometry";
import { FlowDots } from "./FlowDots";

const fmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

function Chip({ lane, y, side }: { lane: FlowLane; y: number; side: "in" | "out" }) {
  const cls = `flow-chip absolute w-[25%] -translate-y-1/2 rounded-lg px-1 py-1.5 text-center sm:w-[19%] sm:px-3 sm:py-2 ${side === "in" ? "right-0" : "left-0"}`;
  const body = (
    <>
      <span className="block truncate text-[11px] text-ink-600 sm:text-sm">{lane.label}</span>
      <span className={`ltr-value block truncate text-[13px] font-bold sm:text-lg ${side === "in" ? "text-brand-300" : "text-gold"}`}>{lane.text ?? fmt.format(lane.value)}</span>
    </>
  );
  const style = { top: `${y * 100}%` };
  return lane.href ? (
    <Link href={lane.href} className={cls} style={style}>
      {body}
    </Link>
  ) : (
    <div className={cls} style={style}>
      {body}
    </div>
  );
}

const n = (v: number) => v.toFixed(1);

function Stage({ model, id, className }: { model: FlowModel; id: StageId; className: string }) {
  const { W, H, chip, R } = STAGES[id];
  const max = Math.max(...model.bars, 1);
  const count = model.bars.length;
  const bw = (R * 1.3) / Math.max(count, 5);
  const start = W / 2 - (bw * count) / 2;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={`absolute inset-0 size-full ${className}`} aria-hidden="true">
      {buildPaths(model, W, H, W * chip, R * 0.94).map(({ points: p, width }, i) => {
        const d = `M${n(p[0][0])} ${n(p[0][1])}C${p.slice(1).map((q) => `${n(q[0])} ${n(q[1])}`).join(" ")}`;
        return (
          <g key={i} fill="none" className="stroke-brand-400">
            <path d={d} strokeWidth={n(width * 2)} opacity={0.1} />
            <path d={d} strokeWidth={n(width)} opacity={0.18} />
          </g>
        );
      })}
      <circle cx={W / 2} cy={H / 2} r={R * 1.26} className="fill-gold" opacity={0.05} />
      <circle cx={W / 2} cy={H / 2} r={R} className="fill-night" />
      {ringTicks(W / 2, H / 2, R).map((t, i) => (
        <path key={i} d={t.d} className={t.major ? "stroke-gold" : "stroke-brand-400"} strokeWidth={t.major ? 2 : 1} opacity={t.major ? 1 : 0.45} />
      ))}
      {model.bars.map((b, i) => {
        const h = Math.max(2, (b / max) * R * 0.5);
        const top = b === max;
        // القراءة من اليمين: الأول (الأقدم) على اليمين
        return <rect key={i} x={n(start + (count - 1 - i) * bw + bw * 0.18)} y={n(H / 2 + R * 0.62 - h)} width={n(bw * 0.64)} height={n(h)} rx={1.5} className={top ? "fill-gold" : "fill-brand-400"} opacity={top ? 1 : 0.55} />;
      })}
    </svg>
  );
}

export function LiveFlow({ model, caption, stamp, className }: { model: FlowModel; caption: string; stamp?: string; className?: string }) {
  return (
    <figure className={className}>
      <FlowDots
        model={model}
        footer={
          <span>
            <span className="sr-only">{caption}. </span>
            {stamp}
          </span>
        }
      >
        <Stage model={model} id="narrow" className="sm:hidden" />
        <Stage model={model} id="wide" className="max-sm:hidden" />
        <div dir="rtl">
          {model.inputs.map((l, i) => (
            <Chip key={l.label} lane={l} y={laneY(i, model.inputs.length)} side="in" />
          ))}
          <div className="pointer-events-none absolute left-1/2 top-1/2 w-[34%] -translate-x-1/2 -translate-y-[85%] text-center">
            <p className="ltr-value font-[family-name:var(--font-display)] text-[clamp(1.1rem,3vw,2.4rem)] font-bold leading-none text-ink-950">{model.center.value}</p>
            <p className="mt-1.5 text-[10px] leading-snug text-ink-600 sm:text-sm">{model.center.label}</p>
          </div>
          {model.outputs.map((l, i) => (
            <Chip key={l.label} lane={l} y={laneY(i, model.outputs.length)} side="out" />
          ))}
        </div>
      </FlowDots>
    </figure>
  );
}
