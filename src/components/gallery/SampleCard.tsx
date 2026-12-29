// بطاقة صنف مملوءة بمثال من المهنة: بيانات القالب نفسه بخاناته وتسمياته. تُرسم في صفحة العرض وفي صور الغلاف.
import { Icon } from "@/components/shell/icons";
import type { GalleryTemplate } from "@/core/template-gallery";
import { sampleOf } from "./sample";

export function SampleFields({ t, on = true }: { t: GalleryTemplate; on?: boolean }) {
  return (
    <dl className="grid grid-cols-2 gap-x-3 gap-y-3.5">
      {sampleOf(t).map((f, i) => (
        <div
          key={f.key}
          // الداخل يصعد متتابعاً، والخارج يختفي فوراً: يقاطَع في أي لحظة بلا قفز
          style={{ transitionDelay: on ? `${80 + i * 45}ms` : "0ms" }}
          className={`min-w-0 transition-[opacity,transform] ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${on ? "duration-500" : "translate-y-2 opacity-0 duration-150"}`}
        >
          <dt className="truncate text-xs font-medium text-ink-600">{f.label}</dt>
          <dd className={`mt-1 flex h-10 items-center gap-2 rounded-xl border bg-canvas/60 px-3 text-sm text-ink-900 ${f.conditional ? "border-gold/70" : "border-ink-300/60"}`}>
            {f.checked ? (
              <span className="grid size-4.5 shrink-0 place-items-center rounded-[0.3rem] bg-gold text-night"><Icon name="check" className="size-3.5" strokeWidth={3} /></span>
            ) : null}
            <span className="min-w-0 truncate">{f.value}</span>
            {f.unit ? <span className="ms-auto shrink-0 text-xs text-ink-500">{f.unit}</span> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}
