# النشر السحابي المجاني (Neon + Render)

بدون اشتراك سيرفر: قاعدة البيانات على **Neon** المجانية، والموقع على **Render** المجاني. كلاهما يسمح بالاستخدام التجاري.

| الخدمة | المجاني يشمل | القيد المهم |
| --- | --- | --- |
| Neon (قاعدة البيانات) | 1 GB تخزين، 100 ساعة حوسبة شهرياً | عند نفاد الساعات تتوقف القاعدة حتى الشهر التالي (البيانات لا تُحذف) |
| Render (الموقع) | خدمة ويب مجانية، 512 MB ذاكرة | ينام بعد 15 دقيقة بلا زيارات؛ أول زيارة بعدها تأخذ قرابة دقيقة |

## 1) قاعدة البيانات — Neon (مرة واحدة)

1. أنشئ حساباً على neon.com ← **New Project**.
2. المنطقة: **AWS Europe Central (Frankfurt)**، والإصدار الافتراضي.
3. اضغط **Connect**، وأطفئ **Connection pooling**، ثم انسخ رابط الاتصال (يبدأ بـ `postgresql://neondb_owner:`).
4. من مجلد `warehouse` في PowerShell:

   ```powershell
   $env:CLOUD_ADMIN_URL="<الرابط المنسوخ>"
   npm run db:cloud-setup
   ```

   ينشئ الأدوار وكل الجداول، ويكتب القيم الجاهزة في `.env.cloud.local` (لا يُرفع إلى git).

## 2) الكود — GitHub

مستودع **خاص** باسم `warehouse` يحوي مجلد `warehouse` فقط (Render يسحب منه).

## 3) الموقع — Render

1. سجّل على render.com بحساب GitHub ← **New** ← **Blueprint** ← اختر المستودع. سيقرأ `render.yaml`.
2. املأ المتغيرات:
   - `DATABASE_URL` و`MIGRATION_DATABASE_URL` و`BETTER_AUTH_SECRET`: من `.env.cloud.local`.
   - `PLATFORM_ADMIN_EMAILS`: بريدك (أو أكثر من بريد مفصول بفواصل لمساعديك في الإدارة).
   - `BETTER_AUTH_URL`: رابط الموقع الذي يعطيك إياه Render، مثل `https://warehouse-xxxx.onrender.com`.
   - `LICENSE_SIGNING_SECRET` (اختياري): سرّ توقيع تراخيص الأوفلاين (35 يوماً). إن لم يُضبط يُستخدم `BETTER_AUTH_SECRET`.
     تغييره يُبطل تراخيص كل الأجهزة، فتتجدد تلقائياً عند أول اتصال.
3. بعد أول نشر: افتح الرابط وسجّل ببريدك، ثم افتح `/admin` و`/admin/customers`.

## متى تنتقل للمدفوع

- **Render** أولاً (أرخص خطة مدفوعة لا تنام) عندما يزعج العملاءَ انتظارُ الدقيقة بعد النوم.
- **Neon** عندما تقترب من 100 ساعة حوسبة (تظهر في لوحة Neon ← Usage)، تقريباً عند 20–30 عميلاً يستخدمون النظام يومياً.
- الترقية لا تتطلب أي تغيير في الكود.

## الأقسام الثلاثة على خدمة واحدة (الوضع الحالي، حتى يُستأجر سيرفر)

«المستودع» و«منزلي» و«كايروس للمحاسبة» تعمل على خدمة `warehouse` نفسها وقاعدتها. كل قسم بهويته وجلسته ومتاجره:

| القسم | رابطه للزبون |
| --- | --- |
| المستودع | `/almustawda` (وهو الافتراضي على `/`) |
| منزلي | `/manzili` |
| كايروس للمحاسبة | `/kairos-accounting` |

في إعدادات خدمة Render (إن لم تكن تُدار من `render.yaml`):

- Build Command: `npm ci && npm run build:all`
- Start Command: `npm run db:migrate && npm run start:all`

«المستودع» يعمل دائماً، والقسمان الآخران يبدآن عند أول زيارة وينامان بعد 15 دقيقة خمول. على خدمة بذاكرة 512MB يعمل قسم إضافي واحد في الوقت نفسه (التنقل بين قسمين إضافيين يكلّف إقلاعاً لثوانٍ). حد ذاكرة كل قسم `SECTION_HEAP_MB` (الافتراضي 160).

**الفصل بعد استئجار السيرفر:** يُبنى كل إصدار وحده بـ `NEXT_PUBLIC_APP_EDITION` (انظر `render.separate.yaml`). قسم كل متجر محفوظ في
`tenants.settings->>'section'`، فيُعرف أي متاجر تنتقل إلى أي موقع.

## موقع «منزلي» (القطع والأدوات المنزلية) — موقع مستقل من نفس الكود

«منزلي» إصدار يُباع منفصلاً: اسمه وشعاره وألوانه وصفحته العامة وبياناته التجريبية خاصة به، وأدوات المستودعات
الثقيلة (الأرصفة، الموجات، الطبليات، برج المراقبة، فوترة 3PL، API) غير موجودة فيه إطلاقاً (روابطها 404).
زبونه لا يرى أي أثر لموقع «المستودع»، ولا يشترك معه في حسابات ولا بيانات.

| | المستودع | منزلي |
| --- | --- | --- |
| خدمة Render | `warehouse` | `manzili` |
| `NEXT_PUBLIC_APP_EDITION` | `warehouse` | `homeware` |
| قاعدة البيانات | مشروع Neon الأول | **مشروع Neon ثانٍ مستقل** |
| ملف القيم | `.env.cloud.local` | `.env.cloud.homeware.local` |

### 1) قاعدة بيانات «منزلي» (مرة واحدة)

أنشئ **مشروعاً جديداً** على Neon (لا قاعدة إضافية داخل المشروع الأول: الأدوار مشتركة على مستوى الخادم،
وإعدادها مرة ثانية يجدد كلمات مرور «المستودع» ويقطعه — والسكربت يرفض ذلك تلقائياً). ثم من مجلد `warehouse`:

```powershell
$env:NEXT_PUBLIC_APP_EDITION="homeware"
$env:CLOUD_ADMIN_URL="<رابط مشروع منزلي من Neon>"
npm run db:cloud-setup
```

تُكتب القيم في `.env.cloud.homeware.local`.

### 2) الموقع على Render

ملف `render.yaml` يعرّف الخدمتين. من لوحة Render: **Blueprint** ← **Sync** فتظهر خدمة `manzili`، واملأ متغيراتها
من `.env.cloud.homeware.local` (`DATABASE_URL`، `MIGRATION_DATABASE_URL`، `BETTER_AUTH_SECRET`)، و`BETTER_AUTH_URL`
برابطها (مثل `https://manzili-xxxx.onrender.com`)، و`PLATFORM_ADMIN_EMAILS` ببريدك. لوحة الإدارة `/admin` في كل موقع
تخص زبائنه وحده.

### التشغيل المحلي

```powershell
npm run dev            # المستودع  → http://localhost:3100  (قاعدة .data/pglite)
npm run dev:homeware   # منزلي     → http://localhost:3300  (قاعدة .data/pglite-homeware)
```

يعملان معاً بجلسات منفصلة، ويُبنى كل منهما في مجلده (`.next` و`.next-homeware`).
أيقونات الإصدارات الثلاثة وصور المشاركة تُولَّد كلها من `src/core/brand-marks.json` بـ `node scripts/brand.mjs`.
