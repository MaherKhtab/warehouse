"use client";
// «ارفع السقف» — مستودعك مرسوماً بإسقاط متساوي القياس (SVG دقيق، بإضاءة النهار).
// عند ظهوره يرتفع السقف عن المبنى ويختفي فيكشف ما بداخله، ثم تسقط الكراتين على رفوفها وتبدأ الطرود بالحركة.
// كل ما فيه رقم حقيقي (انظر DESIGN.md):
//  - الرفوف هي مواقعك الفعلية (حتى 8)، وعدد الكراتين على كل رف = امتلاؤه (لوغاريتمي من عدد الأصناف المخزّنة).
//  - السير الأيمن يحمل حركات الوارد من الموردين إلى منطقة الاستلام، والأيسر حركات الصادر إلى عربة العملاء.
//    عدد الطرود = عدد الحركات (حتى 6)، وسرعتها من معدلها اليومي.
// الحركة: transform و opacity فقط؛ تبدأ عند الظهور وتهدأ حتى التوقف، وتستيقظ بالمؤشر، وثابتة تماماً تحت تقليل الحركة.
import Link from "next/link";
import { useEffect, useRef, type CSSProperties } from "react";
import { laneDuration, rackFill, type DockData } from "@/core/dashboard/dock-layout";

/* ── الإسقاط: x يمتد يميناً للأسفل، y يساراً للأسفل، z للأعلى. الوحدة = متر تقريباً ── */
const S = 40;
const COS = Math.cos(Math.PI / 6);
type Pt = readonly [number, number];
const P = (x: number, y: number, z: number): Pt => [(x - y) * COS * S, (x + y) * 0.5 * S - z * S];

/* ── المبنى ── */
const W = 13; // عمق المبنى على x
const D = 8; // عرضه على y
const WALL_H = 2.4;
const RACK = { l: 1.35, d: 0.75, level: 0.5, levels: 4, slots: 2 } as const;
const COL_X = (c: number) => 3.0 + (3 - c) * 1.7; // الرف الأول قرب الاستلام (اليمين)
const ROW_Y = [1.5, 5.25] as const;
const IN_BELT = { x0: 10.2, x1: 14.0, y: 3.45, w: 0.6 } as const; // من الشاحنة إلى الاستلام
const OUT_BELT = { y0: 4.7, y1: 9.0, x: 0.95, w: 0.6 } as const; // من التجهيز إلى العربة
const BELT_H = 0.22;
const PARCEL = 0.42;
const MAX_PARCELS = 6;

interface Face {
  pts: Pt[];
  fill: string;
  stroke?: string;
}
interface Tone {
  top: string;
  r: string; // الوجه +x (يمين الشاشة)
  l: string; // الوجه +y (يسارها)
  edge?: string;
}

const pts = (p: Pt[]) => p.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(" ");

/** صندوق محاذٍ للمحاور: الوجهان المرئيان ثم السطح. */
function box(x: number, y: number, z: number, w: number, d: number, h: number, t: Tone): Face[] {
  return [
    { pts: [P(x, y + d, z), P(x + w, y + d, z), P(x + w, y + d, z + h), P(x, y + d, z + h)], fill: t.l, stroke: t.edge },
    { pts: [P(x + w, y, z), P(x + w, y + d, z), P(x + w, y + d, z + h), P(x + w, y, z + h)], fill: t.r, stroke: t.edge },
    { pts: [P(x, y, z + h), P(x + w, y, z + h), P(x + w, y + d, z + h), P(x, y + d, z + h)], fill: t.top, stroke: t.edge },
  ];
}
/** مستطيل على الأرض (z ثابت). */
const flat = (x: number, y: number, w: number, d: number, z: number, fill: string, stroke?: string): Face => ({
  pts: [P(x, y, z), P(x + w, y, z), P(x + w, y + d, z), P(x, y + d, z)],
  fill,
  stroke,
});

const T = {
  slab: { top: "#fbfaf6", r: "#e4dfd4", l: "#d6cfc1" },
  wall: { top: "#ffffff", r: "#e9e3d8", l: "#f1ece3" },
  curb: { top: "#ffffff", r: "#ddd6c9", l: "#e8e2d7" },
  post: { top: "#2dd4bf", r: "#0f766e", l: "#115e59" },
  beam: { top: "#e2e8f0", r: "#94a3b8", l: "#b6c2d1" },
  crate: { top: "#ecd3a8", r: "#d6ac72", l: "#c29257", edge: "rgb(120 80 40 / 0.18)" },
  belt: { top: "#3a475f", r: "#1b2436", l: "#273249" },
  trailer: { top: "#ffffff", r: "#eef2f5", l: "#dfe5eb", edge: "rgb(15 23 42 / 0.08)" },
  cabIn: { top: "#14b8a6", r: "#0f766e", l: "#115e59" },
  cabOut: { top: "#fb7185", r: "#e11d48", l: "#be123c" },
  chassis: { top: "#273249", r: "#111827", l: "#1b2436" },
  door: { top: "#2dd4bf", r: "#0d9488", l: "#0f766e" },
} satisfies Record<string, Tone>;

interface RackDraw {
  code: string;
  items: number;
  faces: Face[]; // الإطار الخلفي والرفوف
  front: Face[]; // القائم الأمامي يُرسم فوق الكراتين
  crates: { faces: Face[]; tape: [Pt, Pt]; delay: number }[];
  chip: Pt;
}

interface Stream {
  dir: "in" | "out";
  count: number;
  duration: number;
  delta: Pt;
  parcels: { faces: Face[]; tape: [Pt, Pt]; phase: number }[];
}

function buildScene(data: DockData) {
  const racks = data.racks.slice(0, 8);
  const maxItems = Math.max(0, ...racks.map((r) => r.items));
  const cols = Math.min(4, Math.max(1, Math.ceil(racks.length / 2)));

  const rackDraws: RackDraw[] = racks
    .map((r, i) => ({ r, x: COL_X(i % cols), y: ROW_Y[i < cols ? 0 : 1], i }))
    .sort((a, b) => a.x + a.y - (b.x + b.y))
    .map(({ r, x, y, i }) => {
      const { l, d, level, levels, slots } = RACK;
      const top = levels * level + 0.12;
      const post = (px: number, py: number) => box(px, py, 0, 0.08, 0.08, top, T.post);
      const faces: Face[] = [...post(x, y), ...post(x + l - 0.08, y), ...post(x, y + d - 0.08)];
      const filled = r.items > 0 ? Math.max(1, Math.round(rackFill(r.items, maxItems) * levels * slots)) : 0;
      const crates: RackDraw["crates"] = [];
      for (let lv = 0; lv < levels; lv++) {
        const z = 0.1 + lv * level;
        faces.push(...box(x, y, z, l, d, 0.05, T.beam));
        for (let s = 0; s < slots; s++) {
          const n = lv * slots + s;
          if (n >= filled) continue;
          const cw = (l - 0.3) / slots;
          const cx = x + 0.12 + s * (cw + 0.06);
          const cy = y + 0.1;
          const cd = d - 0.2;
          const ch = level - 0.14;
          crates.push({
            faces: box(cx, cy, z + 0.05, cw, cd, ch, T.crate),
            tape: [P(cx + cw / 2, cy, z + 0.05 + ch), P(cx + cw / 2, cy + cd, z + 0.05 + ch)],
            delay: 650 + i * 110 + n * 55,
          });
        }
      }
      // قضبان السطح العلوي تكمل الإطار
      faces.push(...box(x, y, top - 0.06, l, d, 0.06, T.post));
      return { code: r.code, items: r.items, faces, front: post(x + l - 0.08, y + d - 0.08), crates, chip: P(x + l / 2, y + d + 0.35, 0) };
    });

  const flow = (k: string) => data.lanes.find((f) => f.kind === k);
  const stream = (dir: "in" | "out", count: number): Stream | null => {
    if (count <= 0) return null;
    const n = Math.min(count, MAX_PARCELS);
    const startW: [number, number] = dir === "in" ? [IN_BELT.x1 - 0.1, IN_BELT.y + 0.09] : [OUT_BELT.x + 0.09, OUT_BELT.y0];
    const endW: [number, number] = dir === "in" ? [IN_BELT.x0, IN_BELT.y + 0.09] : [OUT_BELT.x + 0.09, OUT_BELT.y1 - 0.1];
    const a = P(startW[0], startW[1], 0);
    const b = P(endW[0], endW[1], 0);
    const z = BELT_H;
    const [sx, sy] = dir === "in" ? [startW[0] - PARCEL, startW[1]] : startW;
    return {
      dir,
      count,
      duration: laneDuration(count, data.days),
      delta: [b[0] - a[0], b[1] - a[1]],
      parcels: Array.from({ length: n }, (_, i) => ({
        faces: box(sx, sy, z, PARCEL, PARCEL, PARCEL * 0.85, T.crate),
        tape: [P(sx + PARCEL / 2, sy, z + PARCEL * 0.85), P(sx + PARCEL / 2, sy + PARCEL, z + PARCEL * 0.85)],
        phase: i / n,
      })),
    };
  };
  const streams = [stream("in", flow("supplier")?.inbound ?? 0), stream("out", flow("customer")?.outbound ?? 0)].filter(
    (s): s is Stream => s !== null,
  );

  /* المبنى: الأرضية، الجداران الخلفيان، النوافذ، المناطق المرسومة، العتبات الأمامية والبوابات */
  const ground: Face[] = [
    { pts: [P(-0.6, -0.6, -0.35), P(W + 6, -0.6, -0.35), P(W + 6, D + 3.6, -0.35), P(-0.6, D + 3.6, -0.35)], fill: "rgb(15 23 42 / 0.035)" },
    ...box(0, 0, -0.35, W, D, 0.35, T.slab),
  ];
  const grid: [Pt, Pt][] = [];
  for (let gx = 1; gx < W; gx++) grid.push([P(gx, 0, 0), P(gx, D, 0)]);
  for (let gy = 1; gy < D; gy++) grid.push([P(0, gy, 0), P(W, gy, 0)]);
  const zones: Face[] = [
    flat(10.0, 1.2, 2.7, 5.1, 0, "rgb(13 148 136 / 0.07)", "rgb(13 148 136 / 0.45)"),
    flat(0.45, 4.4, 1.75, 3.4, 0, "rgb(225 29 72 / 0.06)", "rgb(225 29 72 / 0.4)"),
  ];
  const aisle: [Pt, Pt][] = [
    [P(2.7, 2.45, 0), P(9.8, 2.45, 0)],
    [P(2.7, 5.05, 0), P(9.8, 5.05, 0)],
  ];
  const walls: Face[] = [...box(0, 0, 0, W, 0.2, WALL_H, T.wall), ...box(0, 0.2, 0, 0.2, D - 0.2, WALL_H, T.wall)];
  const windows: Face[] = [];
  for (let wx = 0.8; wx < W - 1; wx += 2.1) windows.push({ pts: [P(wx, 0.2, 1.45), P(wx + 1.5, 0.2, 1.45), P(wx + 1.5, 0.2, 2.0), P(wx, 0.2, 2.0)], fill: "#d5ecef" });
  for (let wy = 0.9; wy < D - 1; wy += 2.1) windows.push({ pts: [P(0.2, wy, 1.45), P(0.2, wy + 1.5, 1.45), P(0.2, wy + 1.5, 2.0), P(0.2, wy, 2.0)], fill: "#cfe7ea" });

  const curb = (segs: [number, number, number, number][]) => segs.flatMap(([x, y, w, d]) => box(x, y, 0, w, d, 0.28, T.curb));
  const curbs = curb([
    [W - 0.18, 0, 0.18, 2.8],
    [W - 0.18, 4.7, 0.18, D - 4.7],
    [2.2, D - 0.18, W - 2.2, 0.18],
    [0, D - 0.18, 0.4, 0.18],
  ]);
  const doorFrame = (a: [number, number], b: [number, number], lintel: [number, number, number, number]) => [
    ...box(a[0], a[1], 0, 0.16, 0.16, 2.0, T.door),
    ...box(b[0], b[1], 0, 0.16, 0.16, 2.0, T.door),
    ...box(lintel[0], lintel[1], 1.9, lintel[2], lintel[3], 0.16, T.door),
  ];
  const doors = [...doorFrame([W - 0.17, 2.7], [W - 0.17, 4.7], [W - 0.17, 2.7, 0.16, 2.16]), ...doorFrame([0.3, D - 0.17], [2.15, D - 0.17], [0.3, D - 0.17, 2.01, 0.16])];

  const belts: Face[] = [
    ...box(IN_BELT.x0, IN_BELT.y, 0, IN_BELT.x1 - IN_BELT.x0, IN_BELT.w, BELT_H, T.belt),
    ...box(OUT_BELT.x, OUT_BELT.y0, 0, OUT_BELT.w, OUT_BELT.y1 - OUT_BELT.y0, BELT_H, T.belt),
  ];
  const rollers: [Pt, Pt][] = [];
  for (let rx = IN_BELT.x0 + 0.15; rx < IN_BELT.x1; rx += 0.3) rollers.push([P(rx, IN_BELT.y + 0.06, BELT_H), P(rx, IN_BELT.y + IN_BELT.w - 0.06, BELT_H)]);
  for (let ry = OUT_BELT.y0 + 0.15; ry < OUT_BELT.y1; ry += 0.3) rollers.push([P(OUT_BELT.x + 0.06, ry, BELT_H), P(OUT_BELT.x + OUT_BELT.w - 0.06, ry, BELT_H)]);

  /* المركبات: شاحنة مورد (فيروزية) عند بوابة الاستلام، وعربة عميل (وردية) عند بوابة الصادر */
  const truck: Face[] = [
    ...box(14.1, 3.0, 0.12, 4.2, 1.5, 0.25, T.chassis),
    ...box(14.0, 2.85, 0.35, 3.4, 1.8, 1.6, T.trailer),
    { pts: [P(14.0, 4.65, 0.75), P(17.4, 4.65, 0.75), P(17.4, 4.65, 0.95), P(14.0, 4.65, 0.95)], fill: "#14b8a6" },
    ...box(17.45, 2.95, 0.3, 0.95, 1.6, 1.25, T.cabIn),
    { pts: [P(18.4, 3.1, 0.95), P(18.4, 4.4, 0.95), P(18.4, 4.4, 1.4), P(18.4, 3.1, 1.4)], fill: "#1b2436" },
  ];
  const van: Face[] = [
    ...box(0.55, 9.1, 0.12, 1.4, 2.3, 0.22, T.chassis),
    ...box(0.45, 9.0, 0.32, 1.6, 1.65, 1.2, T.trailer),
    { pts: [P(0.45, 10.65, 0.65), P(2.05, 10.65, 0.65), P(2.05, 10.65, 0.82), P(0.45, 10.65, 0.82)], fill: "#fb7185" },
    ...box(0.55, 10.65, 0.3, 1.4, 0.75, 0.95, T.cabOut),
    { pts: [P(0.7, 11.4, 0.75), P(1.8, 11.4, 0.75), P(1.8, 11.4, 1.1), P(0.7, 11.4, 1.1)], fill: "#1b2436" },
  ];

  const roof = box(-0.05, -0.05, WALL_H, W + 0.1, D + 0.1, 0.16, { top: "#ffffff", r: "#d9e7e5", l: "#c9dbd8", edge: "rgb(13 148 136 / 0.35)" });

  /* إطار العرض: حدود كل ما يُرسم */
  const all: Pt[] = [...ground, ...walls, ...truck, ...van, ...roof].flatMap((f) => f.pts);
  const minX = Math.min(...all.map((p) => p[0])) - 12;
  const maxX = Math.max(...all.map((p) => p[0])) + 12;
  const minY = Math.min(...all.map((p) => p[1])) - 18;
  const maxY = Math.max(...all.map((p) => p[1])) + 8;
  const vb = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  const pct = ([a, b]: Pt) => ({ x: ((a - vb.x) / vb.w) * 100, y: ((b - vb.y) / vb.h) * 100 });

  return {
    vb,
    pct,
    ground,
    grid,
    zones,
    aisle,
    walls,
    windows,
    rackDraws,
    belts,
    rollers,
    streams,
    curbs,
    doors,
    truck,
    van,
    roof,
    anchors: { supplier: P(15.9, 3.75, 2.25), customer: P(1.25, 10.25, 1.85) },
  };
}

function Faces({ faces }: { faces: Face[] }) {
  return (
    <>
      {faces.map((f, i) => (
        <polygon key={i} points={pts(f.pts)} fill={f.fill} stroke={f.stroke} strokeWidth={f.stroke ? 0.8 : undefined} strokeLinejoin="round" />
      ))}
    </>
  );
}
const Lines = ({ lines, stroke, width = 1, dash }: { lines: [Pt, Pt][]; stroke: string; width?: number; dash?: string }) => (
  <>
    {lines.map(([a, b], i) => (
      <line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={stroke} strokeWidth={width} strokeDasharray={dash} strokeLinecap="round" />
    ))}
  </>
);

export interface Warehouse3DFigures {
  days: number;
  totalMovements: number;
  internalTransfers: number;
  itemsOnHand: number;
  racksTotal: number;
  discrepancies: number;
}

type V = CSSProperties & Record<`--${string}`, string | number>;

export function Warehouse3D({ data, figures, showcase = false }: { data: DockData; figures: Warehouse3DFigures; showcase?: boolean }) {
  const rootRef = useRef<HTMLElement>(null);
  useRevealAndFlow(rootRef);
  const s = buildScene(data);
  const inbound = data.lanes.find((l) => l.kind === "supplier")?.inbound ?? 0;
  const outbound = data.lanes.find((l) => l.kind === "customer")?.outbound ?? 0;
  const balanced = figures.discrepancies === 0;
  const sup = s.pct(s.anchors.supplier);
  const cus = s.pct(s.anchors.customer);

  return (
    <section
      ref={rootRef}
      aria-labelledby="whc-title"
      className="whc relative overflow-hidden rounded-[1.75rem] bg-white text-ink-900 shadow-lift ring-1 ring-ink-900/5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5 sm:px-7 sm:pt-6">
        <div className="min-w-0">
          <h2 id="whc-title" className="text-lg font-semibold">
            {showcase ? "المستودع التجريبي من الداخل" : "مستودعك من الداخل"}
          </h2>
          <p className="mt-0.5 text-sm text-ink-500">
            {showcase ? "رفعنا السقف عن المستودع الجاهز الذي تحصل عليه: " : "رفعنا السقف: "}
            كل كرتونة صنف مخزّن على رفّه الحقيقي، وكل طرد حركة مسجّلة
          </p>
        </div>
        <span
          className={`whc-chip-in inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ring-1 ${
            balanced ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : "bg-rose-50 text-rose-700 ring-rose-200"
          }`}
        >
          <span aria-hidden="true" className={`size-1.5 rounded-full ${balanced ? "bg-emerald-500" : "bg-rose-500"}`} />
          {balanced ? "الدفتر متوازن" : `${figures.discrepancies} فروقات في الجرد`}
        </span>
      </div>

      <div
        className="whc-stage"
        data-dock
        style={{ "--ar": `${s.vb.w} / ${s.vb.h}` } as V}
        role="img"
        aria-label={`مستودعك من الداخل: ${s.rackDraws.length} رفوف، ${inbound} حركة وارد من الموردين و${outbound} حركة صادر إلى العملاء خلال ${data.days} يوماً`}
      >
        <svg viewBox={`${s.vb.x} ${s.vb.y} ${s.vb.w} ${s.vb.h}`} aria-hidden="true" focusable="false">
          <g className="whc-shell">
            <Faces faces={s.ground} />
            <Lines lines={s.grid} stroke="rgb(15 23 42 / 0.05)" />
            <Faces faces={s.zones} />
            <Lines lines={s.aisle} stroke="rgb(13 148 136 / 0.55)" width={1.6} dash="6 5" />
            <Faces faces={s.walls} />
            <Faces faces={s.windows} />
          </g>

          {s.rackDraws.map((r, ri) => (
            <g key={r.code} className="whc-rack" style={{ "--i": ri } as V}>
              <Faces faces={r.faces} />
              {r.crates.map((c, ci) => (
                <g key={ci} className="whc-box" style={{ "--d": `${c.delay}ms` } as V}>
                  <Faces faces={c.faces} />
                  <line x1={c.tape[0][0]} y1={c.tape[0][1]} x2={c.tape[1][0]} y2={c.tape[1][1]} stroke="#f6e7c9" strokeWidth={2.2} />
                </g>
              ))}
              <Faces faces={r.front} />
            </g>
          ))}

          <g className="whc-shell">
            <Faces faces={s.belts} />
            <Lines lines={s.rollers} stroke="#5f6b80" width={1} />
          </g>

          {s.streams.map((st) =>
            st.parcels.map((p, i) => (
              <g
                key={`${st.dir}-${i}`}
                className="whc-parcel"
                data-parcel
                data-dx={st.delta[0].toFixed(2)}
                data-dy={st.delta[1].toFixed(2)}
                data-phase={p.phase}
                data-duration={st.duration}
                style={{ transform: `translate(${(st.delta[0] * p.phase).toFixed(1)}px, ${(st.delta[1] * p.phase).toFixed(1)}px)` }}
              >
                <Faces faces={p.faces} />
                <line x1={p.tape[0][0]} y1={p.tape[0][1]} x2={p.tape[1][0]} y2={p.tape[1][1]} stroke={st.dir === "in" ? "#2dd4bf" : "#fb7185"} strokeWidth={2.4} />
              </g>
            )),
          )}

          <g className="whc-shell">
            <Faces faces={s.curbs} />
            <Faces faces={s.doors} />
          </g>
          <g className="whc-vehicle in">
            <Faces faces={s.truck} />
          </g>
          <g className="whc-vehicle out">
            <Faces faces={s.van} />
          </g>

          <g className="whc-roof">
            <Faces faces={s.roof} />
          </g>
        </svg>

        {/* اللافتات: نص HTML بحجمه الحقيقي فوق الرسم، فتبقى مقروءة على كل الشاشات */}
        {s.rackDraws.map((r, i) => {
          const c = s.pct(r.chip);
          return (
            <span key={r.code} className="whc-tag" style={{ "--px": `${c.x}%`, "--py": `${c.y}%`, "--i": i } as V}>
              <b className="ltr-value">{r.code}</b>
              <span className="tabular-nums">{r.items}</span>
            </span>
          );
        })}
        <Link href={showcase ? "/signup" : "/stock?kind=receipt"} className="whc-gate in" style={{ "--px": `${sup.x}%`, "--py": `${sup.y}%` } as V}>
          <span className="whc-gate-k">من الموردين</span>
          <span className="whc-gate-v">
            <b className="tabular-nums">{inbound}</b> وارد
          </span>
        </Link>
        <Link href={showcase ? "/signup" : "/stock?kind=issue"} className="whc-gate out" style={{ "--px": `${cus.x}%`, "--py": `${cus.y}%` } as V}>
          <span className="whc-gate-k">إلى العملاء</span>
          <span className="whc-gate-v">
            <b className="tabular-nums">{outbound}</b> صادر
          </span>
        </Link>
      </div>

      <dl className="grid grid-cols-2 border-t border-ink-900/5 sm:grid-cols-4">
        {[
          { label: "أصناف بالرصيد", value: figures.itemsOnHand },
          { label: showcase ? "حركات في الدفتر" : `حركات آخر ${figures.days} يوماً`, value: figures.totalMovements },
          { label: "نقل داخلي بين الرفوف", value: figures.internalTransfers },
          { label: "مواقع فعلية", value: figures.racksTotal },
        ].map((f, i) => (
          <div key={f.label} className={`border-ink-900/5 px-5 py-4 sm:px-7 ${i % 2 ? "" : "max-sm:border-e"} ${i < 2 ? "max-sm:border-b" : ""} ${i < 3 ? "sm:border-e" : ""}`}>
            <dt className="text-xs text-ink-500">{f.label}</dt>
            <dd className="ltr-value mt-1 text-2xl font-semibold tabular-nums text-ink-900">{f.value.toLocaleString("en-US")}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/* ─────────────── الحركة: كشف مرة واحدة عند الظهور، ثم طرود تتسارع وتهدأ حتى التوقف ─────────────── */

const RUN_MS = 7000;

function useRevealAndFlow(rootRef: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    root.setAttribute("data-armed", "");

    const parcels = Array.from(root.querySelectorAll<SVGGElement>("[data-parcel]"));
    let anims: Animation[] = [];
    const build = () => {
      anims = parcels.map((el) => {
        const dx = Number(el.dataset.dx);
        const dy = Number(el.dataset.dy);
        const duration = Number(el.dataset.duration);
        const a = el.animate(
          [
            { transform: "translate(0px, 0px)", opacity: 0 },
            { transform: `translate(${dx * 0.08}px, ${dy * 0.08}px)`, opacity: 1, offset: 0.08 },
            { transform: `translate(${dx * 0.92}px, ${dy * 0.92}px)`, opacity: 1, offset: 0.92 },
            { transform: `translate(${dx}px, ${dy}px)`, opacity: 0 },
          ],
          { duration, iterations: Infinity, easing: "linear" },
        );
        a.currentTime = Number(el.dataset.phase) * duration;
        a.playbackRate = 0;
        return a;
      });
    };

    let rate = 0;
    let target = 0;
    let frame = 0;
    let coast = 0;
    const step = () => {
      rate += (target - rate) * 0.06;
      if (Math.abs(target - rate) < 0.01) rate = target;
      for (const a of anims) a.playbackRate = rate;
      if (rate === target) {
        frame = 0;
        if (rate === 0) for (const a of anims) a.pause();
        return;
      }
      frame = requestAnimationFrame(step);
    };
    const setSpeed = (v: number) => {
      target = v;
      if (v > 0) for (const a of anims) if (a.playState !== "running") a.play();
      if (!frame) frame = requestAnimationFrame(step);
    };
    const run = () => {
      if (!anims.length) build();
      setSpeed(1);
      clearTimeout(coast);
      coast = window.setTimeout(() => setSpeed(0), RUN_MS);
    };

    let started = false;
    let startTimer = 0;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          if (!started) {
            started = true;
            root.setAttribute("data-play", "");
            startTimer = window.setTimeout(run, 2100);
          }
        } else if (anims.length) {
          clearTimeout(coast);
          setSpeed(0);
        }
      },
      { threshold: 0.25 },
    );
    io.observe(root);
    const onEnter = () => {
      if (started) run();
    };
    root.addEventListener("pointerenter", onEnter);
    root.addEventListener("focusin", onEnter);

    return () => {
      io.disconnect();
      root.removeEventListener("pointerenter", onEnter);
      root.removeEventListener("focusin", onEnter);
      clearTimeout(coast);
      clearTimeout(startTimer);
      cancelAnimationFrame(frame);
      for (const a of anims) a.cancel();
    };
  }, [rootRef]);
}
