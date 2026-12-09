"use client";
// بحث الكتالوج بالكتابة أو بالصوت (يُعرض النص المسموع ويُؤكَّد قبل البحث).
import { useRouter } from "next/navigation";
import { VoiceInput } from "@/components/voice/VoiceInput";
import { inputClass } from "@/components/ui/styles";
import { btn } from "@/components/ui/styles";

export function CatalogSearch({ q }: { q: string }) {
  const router = useRouter();
  const go = (text: string) => {
    const term = text.trim();
    router.push(term ? `/catalog?q=${encodeURIComponent(term)}` : "/catalog");
  };
  return (
    <div className="space-y-3">
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          go(String(new FormData(e.currentTarget).get("q") ?? ""));
        }}
        className="flex gap-2"
      >
        <input
          key={q}
          name="q"
          type="search"
          defaultValue={q}
          aria-label="بحث في الكتالوج"
          placeholder="ابحث بالاسم أو الفئة أو الرمز أو الباركود"
          className={`${inputClass} min-w-0 flex-1`}
        />
        <button className={btn("primary")}>بحث</button>
      </form>
      <VoiceInput
        label="بحث صوتي"
        hint="قل اسم الصنف، مثل «خوذة» أو «كرتون شحن»"
        describe={(t) => (t.trim() ? <p>سأبحث عن: «{t.trim()}»</p> : null)}
        onConfirm={go}
      />
    </div>
  );
}
