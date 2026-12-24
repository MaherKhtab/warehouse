"use client";
// «الرسم المفكَّك»: عمل المستخدم مرسوماً كآلة مفكَّكة إلى طبقات (بضاعة، مال، دفتر) بإسقاط متساوي القياس.
// SVG يُرسم على الخادم ويعمل دون JavaScript؛ الاختيار يملأ طبقة بلون الإصدار. الحركة: انفصال الطبقات مرة
// واحدة، ثم رموز صغيرة تنزل على خطوط التجميع بضع دورات وتستقر. تقليل الحركة = صورة ثابتة صحيحة.
import Link from "next/link";
import { useState } from "react";
import { box, gridCells, points, project, sceneBounds } from "@/core/schematic/iso";

export type Shape =
  | { kind: "box"; h: number; tag?: string; accent?: boolean }
  | { kind: "coins"; count: number; tag?: string }
  | { kind: "line"; weight: number; accent?: boolean };

export interface SchematicLayer {
  id: string;
  title: string;
  /** الرقم الكبير بجانب الطبقة (رقم حقيقي). */
  figure: string;
  note: string;
  href?: string;
  shapes: readonly Shape[];
}

const W = 210;
const D = 150;
const TH = 9;
const TALL = 62;
const GAP = 170;

function Coins({ x, y, z, r, count, on }: { x: number; y: number; z: number; r: number; count: number; on: boolean }) {
  return (
    <g>
      {Array.from({ length: Math.min(Math.max(count, 1), 9) }, (_, i) => {
        const c = project(x, y, z + i * 7);
        const rx = r * 1.22;
        const ry = r * 0.7;
        return (
          <g key={i}>
            <path d={`M ${c.x - rx} ${c.y} v -6 a ${rx} ${ry} 0 0 0 ${rx * 2} 0 v 6 a ${rx} ${ry} 0 0 1 ${-rx * 2} 0 z`} className={on ? "sx-side-on" : "sx-side"} />
            <ellipse cx={c.x} cy={c.y - 6} rx={rx} ry={ry} className={on ? "sx-fill" : "sx-top"} />
          </g>
        );
      })}
    </g>
  );
}

/** محتوى اللوح: صناديق/أعمدة نقود في شبكة، أو أسطر دفتر. */
function Content({ shapes, z, on }: { shapes: readonly Shape[]; z: number; on: boolean }) {
  const lines = shapes.filter((s) => s.kind === "line");
  if (lines.length) {
    const n = lines.length;
    const step = (D - 24) / Math.max(n, 1);
    return (
      <g>
        {lines.map((s, i) => {
          const y = 12 + i * step + step / 2;
          const end = 14 + (W - 28) * Math.min(Math.max((s as Extract<Shape, { kind: "line" }>).weight, 0.08), 1);
          return (
            <g key={i}>
              <polyline points={points([project(14, y, z), project(end, y, z)])} className={on && (s as { accent?: boolean }).accent ? "sx-ink-strong" : "sx-ink"} />
              <circle {...{ cx: project(end, y, z).x, cy: project(end, y, z).y }} r={2.6} className={on ? "sx-dot-on" : "sx-dot"} />
            </g>
          );
        })}
        <polyline points={points([project(W * 0.62, 6, z), project(W * 0.62, D - 6, z)])} className="sx-rule" />
      </g>
    );
  }
  const cells = gridCells(shapes.length, W, D, 12);
  return (
    <g>
      {cells.map((cell, i) => {
        const s = shapes[i] as Shape;
        if (s.kind === "coins") return <Coins key={i} x={cell.x + cell.w / 2} y={cell.y + cell.d / 2} z={z} r={Math.min(cell.w, cell.d) / 2.4} count={s.count} on={on} />;
        const b = s as Extract<Shape, { kind: "box" }>;
        const inset = Math.min(cell.w, cell.d) * 0.08;
        const x = cell.x + inset;
        const y = cell.y + inset;
        const w = cell.w - inset * 2;
        const d = cell.d - inset * 2;
        if (b.h <= 0) return <polygon key={i} points={box(x, y, z, w, d, 0).top} className="sx-empty" />;
        const f = box(x, y, z, w, d, b.h);
        const hot = on || b.accent;
        const mid = project(x + w / 2, y + d / 2, z + b.h);
        return (
          <g key={i}>
            <polygon points={f.left} className={hot ? "sx-side-on" : "sx-side"} />
            <polygon points={f.right} className={hot ? "sx-side2-on" : "sx-side2"} />
            <polygon points={f.top} className={hot ? "sx-fill" : "sx-top"} />
            {b.tag && w > 30 ? (
              <text x={mid.x} y={mid.y + 3} textAnchor="middle" className={hot ? "sx-tag-on" : "sx-tag"}>
                {b.tag}
              </text>
            ) : null}
          </g>
        );
      })}
    </g>
  );
}

export function Exploded({ layers, caption, stamp }: { layers: readonly SchematicLayer[]; caption: string; stamp?: string }) {
  const [active, setActive] = useState<string | null>(null);
  const [run, setRun] = useState(0);
  const n = layers.length;
  const b = sceneBounds(W, D, n, GAP, TALL, TH);
  const pad = 14;
  const view = { x: b.minX - pad, y: b.minY - pad, w: b.width + pad * 2 + 46, h: b.height + pad * 2 };
  const edgeX = view.x + view.w;
  const zOf = (i: number) => (n - 1 - i) * GAP;
  const anchor = (i: number) => project(W, 0, zOf(i) - TH / 2);
  const labelTop = (i: number) => ((anchor(i).y - view.y) / view.h) * 100;

  return (
    <figure className="sx mx-auto max-w-[52rem]" onPointerEnter={() => setRun((r) => r + 1)}>
      <div dir="ltr" className="grid grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] items-stretch max-sm:grid-cols-1">
        <svg viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} className="h-auto w-full" role="img" aria-label={caption}>
          {/* من الأسفل إلى الأعلى: ترتيب الرسم الصحيح */}
          {layers
            .map((layer, i) => ({ layer, i }))
            .reverse()
            .map(({ layer, i }) => {
              const z = zOf(i);
              const plate = box(0, 0, z - TH, W, D, TH);
              const on = active === layer.id;
              const dim = active !== null && !on;
              const a = anchor(i);
              return (
                <g
                  key={layer.id}
                  className={`sx-layer ${dim ? "sx-dim" : ""}`}
                  style={{ "--from": `${(i - (n - 1) / 2) * GAP * -0.55}px`, animationDelay: `${(n - 1 - i) * 90}ms` } as React.CSSProperties}
                  onPointerEnter={() => setActive(layer.id)}
                  onPointerLeave={() => setActive(null)}
                >
                  {/* خطوط التجميع إلى الطبقة التالية */}
                  {i < n - 1
                    ? ([[0, D], [W, D], [W, 0]] as const).map(([px, py]) => {
                        const from = project(px, py, z - TH);
                        return <line key={`${px}-${py}`} x1={from.x} y1={from.y} x2={from.x} y2={from.y + GAP - TH} className="sx-assembly" />;
                      })
                    : null}
                  {i < n - 1 ? (
                    <g key={run}>
                      {[0, 0.8, 1.6].map((delay) => {
                        const from = project(W, D, z - TH);
                        return <rect key={delay} x={from.x - 3.5} y={from.y} width={7} height={7} className="sx-parcel" style={{ "--travel": `${GAP - TH - 7}px`, animationDelay: `${delay + 0.6}s` } as React.CSSProperties} />;
                      })}
                    </g>
                  ) : null}
                  <polygon points={plate.left} className="sx-plate-side" />
                  <polygon points={plate.right} className="sx-plate-side2" />
                  <polygon points={plate.top} className={on ? "sx-plate-on" : "sx-plate"} />
                  <Content shapes={layer.shapes} z={z} on={on} />
                  <line x1={a.x + 4} y1={a.y} x2={edgeX} y2={a.y} className={on ? "sx-leader-on" : "sx-leader"} />
                  <circle cx={a.x + 4} cy={a.y} r={3} className="sx-leader-dot" />
                  <g className="sm:hidden">
                    <circle cx={edgeX - 14} cy={a.y} r={12} className="sx-num" />
                    <text x={edgeX - 14} y={a.y + 4.5} textAnchor="middle" className="sx-num-text">
                      {i + 1}
                    </text>
                  </g>
                </g>
              );
            })}
        </svg>
        <div dir="rtl" className="relative max-sm:hidden">
          {layers.map((layer, i) => (
            <div key={layer.id} className="absolute inset-x-0 -translate-y-1/2 pe-0 ps-3" style={{ top: `${labelTop(i)}%` }}>
              <LayerLabel layer={layer} index={i} active={active === layer.id} onHover={setActive} />
            </div>
          ))}
        </div>
      </div>
      <ol dir="rtl" className="mt-2 grid gap-2 sm:hidden">
        {layers.map((layer, i) => (
          <li key={layer.id}>
            <LayerLabel layer={layer} index={i} active={active === layer.id} onHover={setActive} />
          </li>
        ))}
      </ol>
      {stamp ? <figcaption className="mt-2 text-end text-[11px] text-current opacity-60">{stamp}</figcaption> : null}
    </figure>
  );
}

function LayerLabel({ layer, index, active, onHover }: { layer: SchematicLayer; index: number; active: boolean; onHover: (id: string | null) => void }) {
  const body = (
    <>
      <span className="flex items-baseline gap-2">
        <span className="ltr-value text-[11px] opacity-50">{String(index + 1).padStart(2, "0")}</span>
        <span className="text-sm font-semibold">{layer.title}</span>
      </span>
      <span className="ltr-value mt-0.5 block text-right font-[family-name:var(--font-display)] text-[clamp(1.25rem,2.4vw,1.9rem)] font-bold leading-tight tabular-nums">{layer.figure}</span>
      <span className="block text-xs leading-relaxed opacity-65">{layer.note}</span>
    </>
  );
  const cls = `block w-full border-s-2 ps-2.5 text-start transition-colors ${active ? "border-brand-500" : "border-transparent"}`;
  const events = { onPointerEnter: () => onHover(layer.id), onPointerLeave: () => onHover(null), onFocus: () => onHover(layer.id), onBlur: () => onHover(null) };
  return layer.href ? (
    <Link href={layer.href} className={cls} {...events}>
      {body}
    </Link>
  ) : (
    <button type="button" className={cls} aria-pressed={active} {...events} onClick={() => onHover(active ? null : layer.id)}>
      {body}
    </button>
  );
}
