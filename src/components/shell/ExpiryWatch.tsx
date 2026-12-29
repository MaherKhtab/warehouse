"use client";
// الصفحة المفتوحة لحظة انتهاء المدة تُقفل وحدها. على جهاز الزبون الخادم محلي فنسأله كل نصف دقيقة؛
// وفي المواقع عند العودة إلى التبويب فقط، حتى لا تُبقي التبويبات المنسية الاستضافة مستيقظة.
import { useEffect } from "react";
import { DESKTOP } from "@/core/edition";

const LOCAL_MS = 30_000;
const SITE_GAP_MS = 5 * 60_000;

export function ExpiryWatch() {
  useEffect(() => {
    let last = Date.now();
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      last = Date.now();
      try {
        const res = await fetch("/api/lock", { cache: "no-store" });
        if (res.ok && ((await res.json()) as { locked: boolean }).locked) window.location.reload();
      } catch {
        // لا رد: يُسأل في المرة القادمة، والخادم يرفض أي عملية على أي حال
      }
    };
    const onShow = () => {
      if (DESKTOP || Date.now() - last > SITE_GAP_MS) void check();
    };
    document.addEventListener("visibilitychange", onShow);
    const timer = DESKTOP ? setInterval(() => void check(), LOCAL_MS) : null;
    return () => {
      document.removeEventListener("visibilitychange", onShow);
      if (timer) clearInterval(timer);
    };
  }, []);
  return null;
}
