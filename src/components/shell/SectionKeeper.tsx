"use client";
// الأقسام الثلاثة على عنوان واحد: التبويب الذي أمام المستخدم يثبّت قسمه، فإعادة تحميله تبقى فيه ولو فُتح قسم آخر في تبويب ثانٍ.
import { useEffect } from "react";
import { COMBINED, EDITION } from "@/core/edition";

export function SectionKeeper() {
  useEffect(() => {
    if (!COMBINED) return;
    const keep = () => {
      if (document.visibilityState === "visible") document.cookie = `kairos_site=${EDITION.id}; path=/; max-age=31536000; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
    };
    keep();
    window.addEventListener("focus", keep);
    document.addEventListener("visibilitychange", keep);
    return () => {
      window.removeEventListener("focus", keep);
      document.removeEventListener("visibilitychange", keep);
    };
  }, []);
  return null;
}
