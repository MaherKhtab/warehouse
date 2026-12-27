"use client";
// يحوّل الأرقام العربية إلى لاتينية لحظة كتابتها في خانات الأرقام والرموز والهاتف، في كل صفحات الموقع.
// لوحة مفاتيح الهاتف العربية تكتب «١٢٫٥»؛ بدون هذا يراها المستخدم صحيحة وترفضها الحسابات في الصفحة.
// يعمل قبل React (مرحلة الالتقاط على window) فتصل القيمة المصحَّحة إلى onChange نفسه. والخادم يصحّح أيضاً (lib/numbers).
import { useEffect } from "react";
import { latinDigits } from "@/lib/numbers";

const ARABIC = /[٠-٩۰-۹٫]/;

function wantsLatin(el: HTMLInputElement): boolean {
  if (el.type === "password") return false;
  return /^(decimal|numeric|tel)$/.test(el.inputMode) || el.type === "tel" || el.classList.contains("ltr-value");
}

export function NumericInputs() {
  useEffect(() => {
    // محدِّد القيمة الأصلي: يتجاوز متتبّع React فيرى التغيير ويستدعي onChange بالقيمة الجديدة
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    const onInput = (e: Event) => {
      const el = e.target;
      if (!(el instanceof HTMLInputElement) || !ARABIC.test(el.value) || !wantsLatin(el)) return;
      const at = el.selectionStart;
      setValue?.call(el, latinDigits(el.value));
      if (at !== null) el.setSelectionRange(at, at); // الطول لا يتغير فيبقى المؤشر مكانه
    };
    window.addEventListener("input", onInput, true);
    return () => window.removeEventListener("input", onInput, true);
  }, []);
  return null;
}
