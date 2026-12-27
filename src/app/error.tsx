"use client";
// شاشة الخطأ داخل الموقع: بالعربية، تعيد المحاولة وحدها مرة، ولا تضيّع مكان المستخدم.
// أكثر أسبابها خادم يستيقظ أو اتصال ضعيف، فالمحاولة الثانية تكفي غالباً.
import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon } from "@/components/shell/icons";
import { btn } from "@/components/ui/styles";
import { failureKind } from "@/lib/network";

export default function ErrorPage({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const kind = failureKind(error);
  const [auto, setAuto] = useState(kind !== "app");
  useEffect(() => {
    console.error(error);
  }, [error]);
  useEffect(() => {
    if (!auto) return;
    const id = setTimeout(() => {
      setAuto(false);
      retry();
    }, 2500);
    return () => clearTimeout(id);
  }, [auto, retry]);

  return (
    <div role="alert" className="mx-auto flex min-h-[55vh] max-w-md flex-col items-center justify-center gap-4 px-4 text-center">
      <span className="flex size-14 items-center justify-center rounded-2xl bg-night text-brand-300">
        <Icon name="shield" className="size-7" />
      </span>
      <h1 className="text-2xl font-bold text-ink-900">
        {kind === "offline" ? "أنت دون اتصال" : kind === "update" ? "صدر تحديث للموقع" : kind === "server" ? "الخادم لا يجيب الآن" : "تعذر عرض هذه الصفحة"}
      </h1>
      <p className="text-ink-600">
        {kind === "offline"
          ? "تعود الصفحة وحدها عند رجوع الإنترنت. ما سجّلته محفوظ."
          : kind === "update"
            ? "أعد تحميل الصفحة لتفتح النسخة الجديدة."
            : "بياناتك محفوظة ولم يضع منها شيء."}
        {auto ? " نعيد المحاولة…" : ""}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <button type="button" onClick={() => (kind === "update" ? location.reload() : retry())} className={btn("primary")}>
          {kind === "update" ? "تحميل النسخة الجديدة" : "أعد المحاولة"}
        </button>
        <Link href="/" className={btn("secondary")}>
          الصفحة الرئيسية
        </Link>
      </div>
      {error.digest ? <p className="text-xs text-ink-500">للدعم: <span className="ltr-value">{error.digest}</span></p> : null}
    </div>
  );
}
