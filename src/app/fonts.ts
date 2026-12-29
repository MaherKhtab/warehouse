// IBM Plex Sans Arabic محفوظ محلياً (OFL) — لا اعتماد على الشبكة أثناء البناء أو التشغيل (Offline-First).
// ملفّان لكل وزن: لاتيني ثم عربي؛ المتصفح يأخذ كل حرف من الملف الذي يحتويه.
// preload: خط العناوين العربي وحده. تحميل الملفات العشرة مسبقاً (320 ك.ب) كان يسبق ملف التصميم ويُبقي الشاشة بيضاء
// على اتصال بطيء؛ الباقي يُطلب حين تحتاجه الصفحة، والنص ظاهر بالخط البديل إلى أن يصل.
// adjustFontFallback: false على اللاتيني: وإلا أدخل Next بديلاً من Arial قبل الخط العربي، وArial يحوي العربية فيحجبه.
import localFont from "next/font/local";

export const plexLatin = localFont({
  src: [
    { path: "./fonts/plex-latin-400.woff2", weight: "400", style: "normal" },
    { path: "./fonts/plex-latin-500.woff2", weight: "500", style: "normal" },
    { path: "./fonts/plex-latin-600.woff2", weight: "600", style: "normal" },
    { path: "./fonts/plex-latin-700.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-plex-latin",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
});

export const plexArabic = localFont({
  src: [
    { path: "./fonts/plex-arabic-400.woff2", weight: "400", style: "normal" },
    { path: "./fonts/plex-arabic-500.woff2", weight: "500", style: "normal" },
    { path: "./fonts/plex-arabic-600.woff2", weight: "600", style: "normal" },
    { path: "./fonts/plex-arabic-700.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-plex-arabic",
  display: "swap",
  preload: false,
});

// Alexandria (OFL) للعناوين — خط هندسي متغير الوزن، عربي ولاتيني، محفوظ محلياً.
export const displayLatin = localFont({
  src: [{ path: "./fonts/alexandria-latin.woff2", weight: "100 900", style: "normal" }],
  variable: "--font-display-latin",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
});

export const displayArabic = localFont({
  src: [{ path: "./fonts/alexandria-arabic.woff2", weight: "100 900", style: "normal" }],
  variable: "--font-display-arabic",
  display: "swap",
});
