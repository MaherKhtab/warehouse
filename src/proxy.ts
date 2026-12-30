// حماية تفاؤلية على الحافة: من لا يملك كوكي جلسة يُوجَّه لتسجيل الدخول.
// هذا ليس التحقق الأمني — الجلسة يُتحقق منها فعلياً على الخادم في كل صفحة وServer Action
// (requireUser/requireStore)، والعضوية داخل قاعدة البيانات (app.enter_tenant).
// ويفصل الإصدارات: صفحات الميزات خارج الإصدار وهوية الإصدارات الأخرى «غير موجودة» (404).
import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";
import { DESKTOP, EDITION } from "@/core/edition";
import { isRouteOutsideEdition } from "@/core/edition-routes";
import { AUTH_COOKIE_PREFIX } from "@/server/auth/cookie";

const PUBLIC_PATHS = new Set(["/", "/templates", "/login", "/signup", "/activate", "/api/health", "/api/gallery"]);

/** التفعيل في تطبيق سطح المكتب وحده؛ وغرفة التحكم والتسجيل وصفحات العرض في المواقع وحدها. */
export function isOtherShell(pathname: string, desktop = DESKTOP): boolean {
  return desktop ? /^\/(admin|signup|templates|api\/gallery)(\/|$)/.test(pathname) : pathname === "/activate";
}

/** هوية «المستودع» في جذر public (صورة المشاركة والأيقونات). */
const ROOT_BRAND_ASSETS = /^\/(og-cover\.jpg|icon\.svg|apple-icon\.png|icon-192\.png|icon-512\.png|icon-maskable-512\.png)$/;

/** ملف هوية يخص إصداراً آخر؟ */
export function isForeignBrandAsset(pathname: string): boolean {
  if (pathname.startsWith("/brand/")) return !pathname.startsWith(`/brand/${EDITION.id}/`);
  return EDITION.id !== "warehouse" && ROOT_BRAND_ASSETS.test(pathname);
}

const notFound = (request: NextRequest) => NextResponse.rewrite(new URL("/__not-found", request.url));

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (pathname.startsWith("/brand/") || ROOT_BRAND_ASSETS.test(pathname)) {
    // ملفات الهوية عامة (زاحف معاينة واتساب وتثبيت التطبيق بلا جلسة)، لكن لكل إصدار هويته وحده
    return isForeignBrandAsset(pathname) ? notFound(request) : NextResponse.next();
  }
  // صفحات ميزات ليست من هذا الإصدار: «غير موجودة» لا «مقفلة»
  if (isRouteOutsideEdition(pathname) || isOtherShell(pathname)) return notFound(request);
  if (PUBLIC_PATHS.has(pathname) || pathname.startsWith("/templates/") || getSessionCookie(request, { cookiePrefix: AUTH_COOKIE_PREFIX })) return NextResponse.next();
  const login = new URL("/login", request.url);
  login.searchParams.set("next", `${pathname}${search}`);
  return NextResponse.redirect(login);
}

export const config = {
  // /api/auth تديره Better Auth، و/api/admin يتحقق بمفتاح ADMIN_TOKEN بنفسه، و/api/app بكلمة مرور التفعيل أو الشهادة، و/api/v1 بمفتاح API للمتجر
  // (وميزة api نفسها خارج بعض الإصدارات فيرفضها الخادم)؛ وأصول البناء لا تحتاج حماية.
  // وملفات التطبيق التقدمي (sw.js وoffline.html والبيان) تُجلب دون جلسة: تحويلها لصفحة الدخول
  // يُفشل تسجيل الـ Service Worker وتثبيت التطبيق.
  matcher: ["/((?!api/auth|api/admin|api/app/|api/v1|_next/static|_next/image|favicon.ico|manifest[.]webmanifest|sw[.]js|offline[.]html).*)"],
};
