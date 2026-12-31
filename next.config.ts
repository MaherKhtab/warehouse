import type { NextConfig } from "next";

// كل إصدار يُبنى في مجلده (المستودع: .next، منزلي: .next-homeware) فيعمل الإصداران معاً على نفس الجهاز.
const edition = process.env.NEXT_PUBLIC_APP_EDITION?.trim();

// نسخة سطح المكتب (desktop/build.mjs): بناء مستقل قائم بذاته، يُحزَم داخل التطبيق.
const desktop = process.env.NEXT_PUBLIC_DESKTOP === "1";

const nextConfig: NextConfig = {
  distDir: desktop ? `.next-desktop-${edition}` : edition && edition !== "warehouse" ? `.next-${edition}` : ".next",
  ...(desktop
    ? { output: "standalone" as const, experimental: { isrFlushToDisk: false }, outputFileTracingIncludes: { "/*": ["./db/migrations/*.sql", "./node_modules/@electric-sql/pglite/dist/**"] },
        // بيانات هذا الجهاز وأسراره لا تُحزَم أبداً مع التطبيق
        outputFileTracingExcludes: { "/*": ["./.data/**", "./.env*", "./desktop/**", "./mobile/**", "./test/**", "./.next/**", "./.next-homeware/**", "./.next-accounting/**", "./.next-alhadi/**"] } }
    : {}),
  // الصفحة المفتوحة تعلن نسختها مع كل طلب: الموزّع يعرف قسمها (scripts/sections.mjs)، والنسخة القديمة تُحدَّث بعد كل نشر.
  deploymentId: `${edition || "warehouse"}-${(process.env.RENDER_GIT_COMMIT ?? "local").slice(0, 12)}`,
  cacheComponents: true,
  partialPrefetching: true,
  // PGlite يحمّل ملفات WASM/البيانات من حزمته؛ يُترك خارج الحزمة ليعمل في Node مباشرة.
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  // الـ Service Worker يجب ألا يُخزّن في ذاكرة HTTP حتى تصل تحديثاته فوراً.
  async headers() {
    return [
      // علامة «هذه الاستجابة من التطبيق نفسه»: الـ Service Worker لا يخزّن صفحة بلا هذه العلامة ولا يقدّمها
      // بدل نسخة محفوظة — مثل صفحة الإيقاظ الإنجليزية التي تعرضها Render والخادم نائم، أو بوابة واي فاي.
      { source: "/:path*", headers: [{ key: "X-App-Origin", value: "1" }] },
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
    ];
  },
  turbopack: {
    // نسخة عمل git (worktree) تستعير node_modules بوصلة من المجلد الأصلي: TURBOPACK_ROOT = مجلد يضم الاثنين.
    ...(process.env.TURBOPACK_ROOT ? { root: process.env.TURBOPACK_ROOT } : {}),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
