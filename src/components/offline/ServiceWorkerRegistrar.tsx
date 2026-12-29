"use client";
// يسجّل Service Worker (public/sw.js) في الإنتاج فقط، ويبلغه بالجلسة الحالية:
//  - scope = "مستخدم:متجر" أو null بعد الخروج → أي تغيير يمسح الصفحات المخزنة (عزل بيانات المتاجر).
//  - warm  = صفحات تُخزن مسبقاً لتفتح دون اتصال حتى بعد إعادة التحميل (الصفحة الحالية + التشغيل الميداني والمخزون).
//  - assets = أصول البناء المحمّلة قبل أن يتحكم الـ SW بالصفحة (أول زيارة) كي لا تنقص عند العمل دون اتصال.
// التنقل الداخلي (Link) يجلب RSC لا HTML، لذا تُطلب الصفحة الحالية عند كل تغيير مسار (والـ SW يحدّ التكرار).
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { DESKTOP } from "@/core/edition";

const SW_URL = "/sw.js";

interface SessionMessage {
  type: "SESSION";
  scope: string | null;
  warm: string[];
  assets: string[];
}

function loadedStaticAssets(): string[] {
  if (typeof performance === "undefined" || !performance.getEntriesByType) return [];
  const origin = window.location.origin;
  const paths = new Set<string>();
  for (const entry of performance.getEntriesByType("resource")) {
    if (!entry.name.startsWith(`${origin}/_next/static/`)) continue;
    paths.add(new URL(entry.name).pathname);
  }
  return [...paths];
}

async function post(message: SessionMessage): Promise<void> {
  const registration = await navigator.serviceWorker.ready;
  registration.active?.postMessage(message);
}

/** في التطوير: إزالة أي SW سابق ومخازنه حتى لا تُخدم نسخ قديمة أثناء العمل. */
async function cleanupForDevelopment(): Promise<void> {
  const registrations = await navigator.serviceWorker.getRegistrations();
  await Promise.all(registrations.map((r) => r.unregister()));
  if ("caches" in window) {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n.startsWith("wh-")).map((n) => caches.delete(n)));
  }
}

export function ServiceWorkerRegistrar({ scope, warm }: { scope: string | null; warm: readonly string[] }) {
  const pathname = usePathname();
  const warmKey = warm.join("|");

  useEffect(() => {
    if (DESKTOP || !("serviceWorker" in navigator)) return; // سطح المكتب: الخادم حاضر دائماً، والنسخ المخزنة تبقى بعد التحديث
    if (process.env.NODE_ENV !== "production") {
      void cleanupForDevelopment().catch(() => undefined);
      return;
    }

    let cancelled = false;
    const send = () => {
      if (cancelled) return;
      const pages = scope ? [...new Set([pathname, ...(warmKey ? warmKey.split("|") : [])])] : [];
      void post({ type: "SESSION", scope, warm: pages, assets: scope ? loadedStaticAssets() : [] }).catch(() => undefined);
    };

    navigator.serviceWorker
      .register(SW_URL, { scope: "/", updateViaCache: "none" })
      .then(send)
      .catch(() => {
        // التسجيل تحسين: فشله (متصفح قديم، وضع خاص) لا يعطل التطبيق المتصل
      });
    // أول تثبيت: الـ SW يتحكم بالصفحة بعد clients.claim → نعيد الإرسال كي يخزن ما حُمّل قبله
    navigator.serviceWorker.addEventListener("controllerchange", send);
    return () => {
      cancelled = true;
      navigator.serviceWorker.removeEventListener("controllerchange", send);
    };
  }, [scope, warmKey, pathname]);

  return null;
}
