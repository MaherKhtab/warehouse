import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    // مجلدات بناء الإصدارات الأخرى (منزلي: .next-homeware)
    ".next-*/**",
    // تطبيق سطح المكتب: حزمة مستقلة بتبعياتها (CommonJS لـ Electron)
    "desktop/**",
    "mobile/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
