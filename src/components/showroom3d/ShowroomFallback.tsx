// بديل المعرض الخفيف: رسم SVG بعمق منظوري (طاولة بيضوية وقطع بألوان الكتالوج الحقيقية) بلا WebGL ولا تنزيل.
// يظهر فوراً أثناء تحميل المحرك، ويبقى على الأجهزة الضعيفة وعند انقطاع الشبكة. خادم أو عميل — بلا حالة.
import type { ShowcaseItem, ShowcaseShape } from "@/core/showroom";

function Silhouette({ shape, color }: { shape: ShowcaseShape; color: string }) {
  // كل شكل في صندوق 100×100 وقاعدته عند y=96
  switch (shape) {
    case "pot":
      return (
        <g>
          <rect x="14" y="40" width="72" height="56" rx="20" fill={color} />
          <rect x="8" y="34" width="84" height="12" rx="6" fill={color} opacity=".85" />
          <rect x="42" y="24" width="16" height="10" rx="5" fill="#2a2a2e" />
          <rect x="2" y="48" width="12" height="7" rx="3.5" fill="#2a2a2e" />
          <rect x="86" y="48" width="12" height="7" rx="3.5" fill="#2a2a2e" />
        </g>
      );
    case "pan":
      return (
        <g>
          <path d="M6 70h62l-6 22H12z" fill={color} />
          <rect x="66" y="66" width="34" height="8" rx="4" fill="#2a2a2e" transform="rotate(-10 66 70)" />
        </g>
      );
    case "plate":
    case "set":
      return (
        <g>
          {[0, 1, 2, 3].map((i) => (
            <ellipse key={i} cx="50" cy={90 - i * 9} rx="44" ry="9" fill="#fff" stroke="#c9a24a" strokeWidth="1.5" />
          ))}
          {shape === "set" ? <path d="M58 40h22v18a10 10 0 0 1-10 10h-2a10 10 0 0 1-10-10z" fill="#fff" stroke="#e5d6c4" /> : null}
        </g>
      );
    case "cup":
      return (
        <g>
          <ellipse cx="50" cy="90" rx="38" ry="7" fill="#fff" stroke="#c9a24a" strokeWidth="1.5" />
          <path d="M28 50h44l-6 34H34z" fill="#fff" stroke="#e5d6c4" />
          <path d="M72 58q14 4 2 18" fill="none" stroke="#e5d6c4" strokeWidth="5" />
        </g>
      );
    case "jar":
      return (
        <g>
          <rect x="22" y="26" width="56" height="70" rx="10" fill="#e8f4f6" stroke="#b7d3d8" strokeWidth="2" opacity=".9" />
          <rect x="26" y="60" width="48" height="32" rx="6" fill="#b88a4a" opacity=".85" />
          <rect x="20" y="18" width="60" height="12" rx="5" fill="#7a8f6a" />
        </g>
      );
    case "vase":
      return <path d="M42 8h16v10c0 10 22 18 22 44s-12 34-30 34-30-8-30-34 22-34 22-44z" fill={color} />;
    case "kettle":
      return (
        <g>
          <path d="M22 92 26 40c2-14 16-22 24-22s22 8 24 22l4 52z" fill={color} />
          <rect x="18" y="88" width="64" height="8" rx="3" fill="#2a2a2e" />
          <path d="M74 50 94 30" stroke={color} strokeWidth="8" strokeLinecap="round" />
          <path d="M24 40q-20 14 0 36" fill="none" stroke="#2a2a2e" strokeWidth="7" />
        </g>
      );
    case "blender":
      return (
        <g>
          <path d="M30 6h40l-6 54H36z" fill="#e8f4f6" stroke="#b7d3d8" strokeWidth="2" />
          <path d="M37 40h26l-2 20H39z" fill="#e0884f" opacity=".85" />
          <path d="M24 60h52l4 36H20z" fill={color} stroke="#d8d4cd" />
          <circle cx="50" cy="78" r="5" fill="#c9ced4" />
        </g>
      );
  }
}

/** أيقونة القطعة وحدها (لبطاقات المنتجات). */
export function ShapeIcon({ shape, color, className = "size-20" }: { shape: ShowcaseShape; color: string; className?: string }) {
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden="true">
      <ellipse cx="50" cy="97" rx="38" ry="4" fill="#8a5a3c" opacity=".15" />
      <Silhouette shape={shape} color={color} />
    </svg>
  );
}

export function ShowroomFallback({ items, selected = null }: { items: readonly ShowcaseItem[]; selected?: string | null }) {
  const n = Math.max(items.length, 1);
  // القطع على قوس الطاولة: الخلفية أصغر وأعلى (منظور)، والأمامية أكبر وأدنى
  const placed = items
    .map((item, i) => {
      const a = (i / n) * Math.PI * 2;
      const depth = (Math.cos(a) + 1) / 2; // 1 = أمام
      return { item, x: 300 + Math.sin(a) * 215, y: 150 + depth * 120, s: 0.55 + depth * 0.5, depth };
    })
    .sort((p, q) => p.depth - q.depth);
  return (
    <svg viewBox="0 0 600 360" className="size-full" role="img" aria-label="معرض القطع المنزلية: طاولة عرض عليها القطع بألوانها">
      <defs>
        <linearGradient id="sr-wood" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#d6a774" />
          <stop offset="1" stopColor="#a8723f" />
        </linearGradient>
      </defs>
      <ellipse cx="300" cy="320" rx="270" ry="26" fill="#8a5a3c" opacity=".16" />
      <ellipse cx="300" cy="222" rx="280" ry="92" fill="#8f5f37" />
      <ellipse cx="300" cy="210" rx="280" ry="92" fill="url(#sr-wood)" />
      <ellipse cx="300" cy="210" rx="88" ry="29" fill="none" stroke="#e8c9a0" strokeWidth="2.5" />
      {placed.map(({ item, x, y, s }) => {
        const on = item.sku === selected;
        const size = 100 * s;
        return (
          <g key={item.sku} className="sr3d-fb-item" transform={`translate(${x - size / 2} ${y - size - (on ? 18 : 0)}) scale(${s})`} opacity={selected && !on ? 0.55 : 1}>
            <ellipse cx="50" cy="98" rx="40" ry="8" fill="#f4e8d8" />
            <Silhouette shape={item.shape} color={item.swatches[0] ?? "#ccc"} />
          </g>
        );
      })}
    </svg>
  );
}
