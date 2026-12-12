import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // PGlite يحمّل ملفات WASM/البيانات من حزمته؛ يُترك خارج الحزمة ليعمل في Node مباشرة.
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  // الـ Service Worker يجب ألا يُخزّن في ذاكرة HTTP حتى تصل تحديثاته فوراً.
  async headers() {
    return [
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
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
