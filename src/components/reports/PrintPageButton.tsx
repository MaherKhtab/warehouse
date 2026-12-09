"use client";
// زر طباعة الصفحة الحالية (التقرير المنظم). الأجزاء غير المطبوعة تحمل .no-print.
export function PrintPageButton({ label = "طباعة التقرير" }: { label?: string }) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="rounded-xl bg-ink-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-ink-800"
    >
      {label}
    </button>
  );
}
