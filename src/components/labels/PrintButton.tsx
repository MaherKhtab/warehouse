"use client";
import { count } from "@/lib/arabic";
import { btn } from "@/components/ui/styles";

export function PrintButton({ count: n }: { count: number }) {
  return (
    <button type="button" onClick={() => window.print()} disabled={n === 0} className={btn("brand")}>
      {n ? `طباعة ${count(n, "label")}` : "طباعة"}
    </button>
  );
}
