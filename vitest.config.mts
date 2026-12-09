import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    // كل ملف ينشئ PGlite خاصاً به؛ التهيئة الأولى لـ WASM قد تأخذ ثوانٍ.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
