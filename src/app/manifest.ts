// بيان التطبيق (Web App Manifest): يجعل النظام قابلاً للتثبيت كتطبيق على سطح المكتب والهاتف.
// العمل دون اتصال نفسه يوفّره Service Worker في public/sw.js.
import type { MetadataRoute } from "next";
import { EDITION, type EditionId } from "@/core/edition";

const SHORTCUTS: Record<EditionId, MetadataRoute.Manifest["shortcuts"]> = {
  warehouse: [
    { name: "التشغيل الميداني", short_name: "الميداني", description: "شاشة المسح السريع للأجهزة المحمولة", url: "/floor" },
    { name: "المخزون والحركات", short_name: "المخزون", description: "تسجيل دخول وخروج البضاعة", url: "/stock" },
  ],
  homeware: [
    { name: "تسجيل بيع أو استلام", short_name: "الحركات", description: "بيع، استلام من المورد، نقل بين الفروع، وجرد", url: "/stock" },
    { name: "الأصناف والأطقم", short_name: "الأصناف", description: "الألوان والأطقم والأجهزة بكفالتها", url: "/catalog" },
  ],
  accounting: [
    { name: "نقطة البيع", short_name: "بيع", description: "بيع سريع بالباركود أو بالصوت", url: "/accounting/pos" },
    { name: "قبض أو صرف", short_name: "سند", description: "سند قبض من عميل أو صرف لمورد", url: "/accounting/vouchers" },
  ],
  alhadi: [{ name: "بيع قطعة", short_name: "بيع", description: "بيع سريع بالاسم أو رقم القطعة أو الباركود", url: "/accounting/pos" }],
};

export default function manifest(): MetadataRoute.Manifest {
  const icon = EDITION.icons;
  return {
    id: "/",
    name: EDITION.fullName,
    short_name: EDITION.name,
    description: EDITION.shareDescription,
    lang: "ar",
    dir: "rtl",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#08132d",
    theme_color: EDITION.themeColor,
    categories: ["business", "productivity"],
    icons: [
      { src: icon.png192, sizes: "192x192", type: "image/png", purpose: "any" },
      { src: icon.png512, sizes: "512x512", type: "image/png", purpose: "any" },
      { src: icon.maskable, sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: icon.svg, sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
    shortcuts: (SHORTCUTS[EDITION.id] ?? []).map((s) => ({ ...s, icons: [{ src: icon.png192, sizes: "192x192", type: "image/png" }] })),
  };
}
