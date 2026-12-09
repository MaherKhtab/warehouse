"use client";
import { btn } from "@/components/ui/styles";

export function PrintButton({ count }: { count: number }) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      disabled={count === 0}
      className={btn("brand")}
    >
      طباعة {count} ملصق
    </button>
  );
}
