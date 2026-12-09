"use client";
// مسح للتغليف: امسح الصنف (SKU أو باركود) فيُضاف واحد إلى الكرتونة المفتوحة.
// قاعدة البيانات ترفض تجاوز المجهَّز (W0019) فيظهر الرفض فوراً بصوت واهتزاز.
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition, type KeyboardEvent } from "react";
import { IDLE } from "@/lib/action-state";
import { playCue } from "@/lib/sound";
import { packItemAction } from "@/server/actions/enterprise";
import { inputClass } from "@/components/ui/styles";

export interface PackItem {
  variantId: string;
  sku: string;
  barcode: string | null;
  name: string;
  remaining: number;
}

export function PackScanner({ packageId, items }: { packageId: string; items: readonly PackItem[] }) {
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string; tick: number } | null>(null);

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const code = e.currentTarget.value.trim();
    e.currentTarget.value = "";
    if (!code) return;
    const item = items.find((i) => i.sku === code || i.barcode === code);
    if (!item) {
      playCue("error");
      setMsg({ ok: false, text: `«${code}» ليس من أصناف هذا الطلب`, tick: Date.now() });
      return;
    }
    start(async () => {
      const fd = new FormData();
      fd.set("packageId", packageId);
      fd.set("variantId", item.variantId);
      fd.set("quantity", "1");
      const r = await packItemAction(IDLE, fd);
      if (r.status === "ok") {
        playCue("scan");
        setMsg({ ok: true, text: `+1 ${item.sku}`, tick: Date.now() });
        router.refresh();
      } else if (r.status === "error") {
        playCue("error");
        setMsg({ ok: false, text: r.message, tick: Date.now() });
      }
      ref.current?.focus();
    });
  }

  return (
    <div className="space-y-1.5">
      <span className="relative block">
        <input
          ref={ref}
          onKeyDown={onKey}
          disabled={pending}
          autoComplete="off"
          aria-label="امسح صنفاً للتغليف"
          placeholder="امسح الصنف هنا ثم Enter"
          className={`${inputClass} ltr-value border-dashed`}
        />
        {msg ? <span key={msg.tick} aria-hidden="true" className={`scan-flash pointer-events-none absolute inset-0 rounded-xl ${msg.ok ? "ok" : "bad"}`} /> : null}
      </span>
      <p role="status" aria-live="polite" className={`min-h-5 text-xs ${msg?.ok === false ? "text-rose-700" : "text-emerald-700"}`}>
        {msg ? (
          <span key={msg.tick} className={`inline-block ${msg.ok ? "feedback-in" : "shake"}`}>
            {msg.text}
          </span>
        ) : null}
      </p>
    </div>
  );
}
