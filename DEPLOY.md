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
3. بعد أول نشر: افتح الرابط وسجّل ببريدك، ثم افتح `/admin` (غرفة التحكم).

## تطبيقات سطح المكتب (ويندوز، بلا إنترنت)

الموقع المنشور هو خادم التفعيل، والمثبّت يأخذ منه مفتاح التوقيع عند بنائه، فانشره أولاً (الترحيل 0063) وإلا رفض البناء.
لا تغيّر `LICENSE_SIGNING_SECRET` (أو `BETTER_AUTH_SECRET` إن لم يُضبط) بعد توزيع التطبيقات: لن تصلها التجديدات. ثم من جهاز ويندوز:

```powershell
cd desktop; npm install          # مرة واحدة
node build.mjs warehouse         # ← desktop/dist/warehouse/Kairos-Warehouse-Setup-1.0.0.exe
node build.mjs accounting        # ← desktop/dist/accounting/Kairos-Accounting-Setup-1.0.0.exe
```

- عنوان الخادم مبني داخل التطبيق (`KAIROS_SERVER`، والافتراضي رابط Render الحالي). إن نقلت الموقع لاحقاً: اضبط
  `APP_LICENSE_SERVER` بالعنوان الجديد على الخادم **القديم** وأبقِه يعمل حتى تتصل التطبيقات المثبتة مرة.
- ارفع المثبّتين حيث تشاء، وضع رابطيهما في `APP_DOWNLOAD_WAREHOUSE` و`APP_DOWNLOAD_ACCOUNTING`، فيدخلان في رسالة واتساب.
- المثبّت غير موقّع بشهادة ناشر: يعرض ويندوز تحذير SmartScreen، والمتابعة من «معلومات إضافية» ← «تشغيل على أي حال».
- لإصدار جديد: ارفع `version` في `desktop/package.json` وابنِ. التثبيت فوق القديم يبقي بيانات الزبون.

## متى تنتقل للمدفوع

- **Render** أولاً (أرخص خطة مدفوعة لا تنام) عندما يزعج العملاءَ انتظارُ الدقيقة بعد النوم.
- **Neon** عندما تقترب من 100 ساعة حوسبة (تظهر في لوحة Neon ← Usage)، تقريباً عند 20–30 عميلاً يستخدمون النظام يومياً.
- الترقية لا تتطلب أي تغيير في الكود.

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

ملف `render.yaml` يعرّف الخدمات الثلاث. من لوحة Render: **Blueprint** ← **Sync** فتظهر خدمة `manzili`، واملأ متغيراتها
من `.env.cloud.homeware.local` (`DATABASE_URL` و`MIGRATION_DATABASE_URL`)، و`PLATFORM_ADMIN_EMAILS` ببريدك. سر الجلسات
والرابط يُضبطان تلقائياً. لوحة الإدارة `/admin` في كل موقع
تخص زبائنه وحده، إلا إذا وصلت المواقع ببعضها (القسم التالي).

### غرفة تحكم واحدة حين تكون المواقع منفصلة (اختياري)

على الخدمة الواحدة لا حاجة لهذا: غرفة التحكم ترى الأقسام الثلاثة تلقائياً.

اختر موقعاً واحداً تدير منه الجميع (مثلاً `warehouse`)، وأضف في Render ← Environment الخاص به:

| المتغير | قيمته |
| --- | --- |
| `ADMIN_DB_HOMEWARE` | `MIGRATION_DATABASE_URL` من `.env.cloud.homeware.local` |
| `ADMIN_DB_ACCOUNTING` | `MIGRATION_DATABASE_URL` الخاص بموقع المحاسبة |

- رحّل كل موقع إلى الإصدار نفسه أولاً؛ الموقع الذي لم يُحدَّث يظهر في الغرفة «لم يُحدَّث هذا الموقع بعد» ولا يوقف غيره.
- فتح الغرفة يوقظ قواعد Neon لكل المواقع الموصولة، فيُحسب من ساعات كل منها.

### التشغيل المحلي

```powershell
npm run dev            # المستودع  → http://localhost:3100  (قاعدة .data/pglite)
npm run dev:homeware   # منزلي     → http://localhost:3300  (قاعدة .data/pglite-homeware)
```

يعملان معاً بجلسات منفصلة، ويُبنى كل منهما في مجلده (`.next` و`.next-homeware`).
أيقونات الإصدارات الثلاثة وصور المشاركة تُولَّد كلها من `src/core/brand-marks.json` بـ `node scripts/brand.mjs`.

## موقع «كايروس للمحاسبة» — موقع مستقل من نفس الكود

الخطوات نفسها كـ«منزلي» بمشروع Neon ثالث: `$env:NEXT_PUBLIC_APP_EDITION="accounting"` ثم `npm run db:cloud-setup`، فتُكتب القيم في
`.env.cloud.accounting.local`، وتُملأ بها خدمة `kairos-accounting` على Render.

**ساعات Render المجانية** (750 شهرياً) مشتركة بين كل الخدمات. تُحسب وقت اليقظة فقط، فراقبها من لوحة Render ← Billing حين تكثر الزيارات.

## الأقسام الثلاثة على خدمة واحدة (الإعداد الحالي في render.yaml)

`scripts/sections.mjs` يشغّلها كلها على خدمة وقاعدة واحدة وتبقى الخدمات المنفصلة في `render.separate.yaml`.
أوامر الخدمة على Render: البناء `npm ci && npm run build:all`، والتشغيل `npm run db:migrate && node scripts/sections.mjs start`.
على 512MB يعمل قسم إضافي واحد في الوقت نفسه، فيتأخر التنقل بين قسمين إضافيين ثواني. الروابط: `/almustawda` و`/manzili` و`/kairos-accounting`.
