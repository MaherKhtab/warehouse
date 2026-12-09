-- 0007: جداول Better Auth (الهوية فقط) في مخطط auth المنفصل.
-- مولَّدة من better-auth@1.7.29 نفسها (getMigrations) بخيارات src/server/auth/options.ts —
-- لا تُعدَّل يدوياً؛ اختبار auth.test.ts يتحقق من عدم وجود انحراف بين المكتبة وهذا المخطط.
-- activeTenantId: المتجر النشط للجلسة، يُضبط على الخادم فقط بعد التحقق من العضوية.

create schema if not exists "auth";

create table "auth"."user" ("id" text not null primary key, "name" text not null, "email" text not null unique, "emailVerified" boolean not null, "image" text, "createdAt" timestamptz default CURRENT_TIMESTAMP not null, "updatedAt" timestamptz default CURRENT_TIMESTAMP not null);

create table "auth"."session" ("id" text not null primary key, "expiresAt" timestamptz not null, "token" text not null unique, "createdAt" timestamptz default CURRENT_TIMESTAMP not null, "updatedAt" timestamptz not null, "ipAddress" text, "userAgent" text, "userId" text not null references "auth"."user" ("id") on delete cascade, "activeTenantId" text);

create table "auth"."account" ("id" text not null primary key, "accountId" text not null, "providerId" text not null, "userId" text not null references "auth"."user" ("id") on delete cascade, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" timestamptz, "refreshTokenExpiresAt" timestamptz, "scope" text, "password" text, "createdAt" timestamptz default CURRENT_TIMESTAMP not null, "updatedAt" timestamptz not null);

create table "auth"."verification" ("id" text not null primary key, "identifier" text not null, "value" text not null, "expiresAt" timestamptz not null, "createdAt" timestamptz default CURRENT_TIMESTAMP not null, "updatedAt" timestamptz default CURRENT_TIMESTAMP not null);

create index "session_userId_idx" on "auth"."session" ("userId");

create index "account_userId_idx" on "auth"."account" ("userId");

create index "verification_identifier_idx" on "auth"."verification" ("identifier");

-- بحث الأعضاء بالبريد (app.add_member_by_email) غير حساس لحالة الأحرف
create index "user_email_lower_idx" on "auth"."user" (lower("email"));
