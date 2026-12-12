// حماية تفاؤلية على الحافة: من لا يملك كوكي جلسة يُوجَّه لتسجيل الدخول.
// هذا ليس التحقق الأمني — الجلسة يُتحقق منها فعلياً على الخادم في كل صفحة وServer Action
// (requireUser/requireStore)، والعضوية داخل قاعدة البيانات (app.enter_tenant).
import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE_PREFIX } from "@/server/auth/cookie";

const PUBLIC_PATHS = new Set(["/", "/login", "/signup", "/api/health"]);

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (PUBLIC_PATHS.has(pathname) || getSessionCookie(request, { cookiePrefix: AUTH_COOKIE_PREFIX })) return NextResponse.next();
  const login = new URL("/login", request.url);
  login.searchParams.set("next", `${pathname}${search}`);
  return NextResponse.redirect(login);
}

export const config = {
  // /api/auth تديره Better Auth، و/api/admin يتحقق بمفتاح ADMIN_TOKEN بنفسه، و/api/v1 بمفتاح API للمتجر؛
  // والملفات الثابتة لا تحتاج حماية.
  // والملفات الثابتة العامة (صورة المشاركة og-cover.jpg والأيقونات) يجب أن تصل لزاحف معاينة واتساب دون جلسة.
  // وملفات التطبيق التقدمي (sw.js وoffline.html والبيان والأيقونات) تُجلب دون جلسة: تحويلها لصفحة الدخول
  // يُفشل تسجيل الـ Service Worker وتثبيت التطبيق.
  matcher: [
    "/((?!api/auth|api/admin|api/v1|_next/static|_next/image|favicon.ico|og-cover[.]jpg|icon[.]svg|apple-icon[.]png|icon-192[.]png|icon-512[.]png|icon-maskable-512[.]png|manifest[.]webmanifest|sw[.]js|offline[.]html).*)",
  ],
};
