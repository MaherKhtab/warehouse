// بيان التطبيق (Web App Manifest): يجعل النظام قابلاً للتثبيت كتطبيق على سطح المكتب والهاتف.
// العمل دون اتصال نفسه يوفّره Service Worker في public/sw.js.
import type { MetadataRoute } from "next";
import { EDITION } from "@/core/edition";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: EDITION.fullName,
    short_name: EDITION.name,
    description: "سجّل ما يدخل وما يخرج بالمسح أو الصوت، وتابع العمل في المستودع حتى دون إنترنت.",
    lang: "ar",
    dir: "rtl",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#f6f4ef",
    theme_color: "#0f766e",
    categories: ["business", "productivity"],
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
    shortcuts: [
      {
        name: "التشغيل الميداني",
        short_name: "الميداني",
        description: "شاشة المسح السريع للأجهزة المحمولة",
        url: "/floor",
        icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "المخزون والحركات",
        short_name: "المخزون",
        description: "تسجيل دخول وخروج البضاعة",
        url: "/stock",
        icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
    ],
  };
}
