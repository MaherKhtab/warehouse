# مركز الهادي: وثيقة النظام

تطبيق أندرويد لمحل قطع دراجات نارية، لزبون واحد، يعمل بلا إنترنت بعد التفعيل. نسخة ويندوز متوقفة بطلب المالك، وكودها محفوظ (`siteOnly` في `desktop/build.mjs`).

## 1. المعمارية

| الجزء | الاختيار | السبب |
|---|---|---|
| التطبيق | APK بغلاف Java صغير، وداخله محرك Node وواجهة Next.js | نواة المحاسبة المجرّبة نفسها، وتعود منها نسخة ويندوز متى طُلبت |
| قاعدة البيانات | PostgreSQL مضمّن (PGlite) على الهاتف | قيود ومعاملات حقيقية: الفاتورة والمخزون والصندوق معاً أو لا شيء |
| الاتصال | عند التفعيل والتجديد فقط | لا تُرسل مبيعات ولا أسماء زبائن |
| النسخ الاحتياطي | ملف `.hadi` بتشفير AES-256-GCM ومفتاح من كلمة مرور (scrypt)، ونسخة يومية داخلية لآخر 3 أيام | يُحفظ في أي مكان، ولا يفتحه غير صاحب الكلمة |
| الاشتراك | شهادة موقّعة بمدة، تُجدَّد من `/admin/apps` | يعمل بلا إنترنت حتى موعده |

زبون واحد: اسم المركز ثابت، ولا تجربة مجانية، ولا يقبل الخادم نسخة ثانية (الترحيل 0075). تحتفظ جداول النواة بعمود `tenant_id` داخلياً، وفي الجهاز متجر واحد لا يظهر معه أي تبديل.

## 2. مخطط البيانات

```mermaid
erDiagram
  product_templates ||--o{ product_variants : "نسخة تُباع"
  product_templates ||--o{ custom_field_values : "خانات القسم"
  tenant_custom_fields ||--o{ custom_field_values : "تعريف الخانة"
  product_variants ||--o{ stock_movements : "حركة"
  product_variants ||--o{ stock_items : "رصيد"
  product_variants ||--o{ price_changes : "سجل السعر"
  acc_parties ||--o{ acc_invoices : "عميل أو مورد"
  acc_invoices ||--|{ acc_invoice_lines : "سطور"
  product_variants ||--o{ acc_invoice_lines : "صنف"
  acc_invoices ||--o| acc_installment_plans : "تقسيط"
  acc_installment_plans ||--|{ acc_installments : "أقساط"
  acc_parties ||--o{ acc_cheques : "شيكات"
  acc_parties ||--o{ acc_vouchers : "قبض ودفع"
  acc_accounts ||--o{ acc_vouchers : "الصندوق"
  acc_journal_entries ||--|{ acc_journal_lines : "مدين ودائن"
  acc_accounts ||--o{ acc_journal_lines : "حساب"

  product_templates { uuid id text name text brand jsonb attributes "رقم القطعة OEM" }
  product_variants { uuid id text sku text barcode numeric price numeric price_usd "يتبع الصرف" numeric reorder_point "حد التنبيه" }
  tenant_custom_fields { text key text label text type jsonb options jsonb rules "شرط الظهور بالقسم" }
  custom_field_values { uuid field_id uuid template_id jsonb value }
  acc_accounts { text code text name text cash_kind text currency "ليرة أو USD" }
  acc_invoices { text kind "بيع، شراء، مرتجع" text payment_mode numeric total }
  acc_installments { date due_date numeric amount }
  fx_rates { numeric rate numeric round_to timestamptz set_at }
```

### خانات الأقسام (`src/core/parts-sections.ts`)

رقم القطعة وماركتها والمنشأ والكفالة والباركود وحد التنبيه لكل الأصناف. ثم تظهر خانات القسم المختار:

| القسم | خاناته |
|---|---|
| كهربا | ماركة الدراجة، الموديل، سعة المحرك، من سنة، إلى سنة، الفولتية، الأمبير، النوعية (أصلية أو تجارية) |
| ميكانيك | ماركة الدراجة، الموديل، سعة المحرك، السنوات، جهة التركيب، رقم المحرك، رقم الشاسيه، حالة القطعة |
| إكسسوارات وزينة | النوع، اللون أو الخامة، المقاس أو الإصدار، التوافق، لأي دراجة |
| قطع خارجية | نوع القطعة، ماركة الدراجة، الموديل، سعة المحرك، السنوات، الجهة، حالة الدهان |

لإضافة خانة: سطر في الملف نفسه ورفع `ALHADI_SETUP_VERSION`، فتصل مع التحديث ولا تمس البيانات.

## 3. تدفق الشاشات

1. **البيع:** بحث بالاسم أو رقم القطعة أو الباركود أو الدراجة وسنتها («YBR125 2015»)، مع أزرار الأقسام ← السلة ← نقداً أو على الحساب ← إيصال واتساب أو طباعة. الصنف غير الموجود يكفيه اسم وسعر، ويُحفظ مع خاناته.
2. **بطاقة القطعة:** اختيار القسم يبدّل الخانات. ثم الباركود، و«نبّهني حين تبقى»، والسعر بالدولار أو بالليرة.
3. **سعر الدولار والأسعار:** سعر جديد يعيد تسعير كل الأصناف المربوطة مرة واحدة، ويُسجَّل كل تغيير.
4. **الصناديق:** صندوق ليرة وصندوق دولار، والصرف بينهما بقيد واحد، وعدّ الصندوق آخر اليوم.
5. **الزبائن والموردون:** كشف حساب فوري، يُطبع أو يُرسل بواتساب. والأقساط والشيكات بمواعيدها، والمتأخر منها في الرئيسية.
6. **الأرباح:** البيع ناقص تكلفة القطعة ناقص المصاريف. قطعة بيعت قبل إدخال تكلفتها تظهر ربحاً كاملاً حتى تُسجَّل فاتورة شرائها.

## 4. البناء والنشر

الترتيب مهم: لا يقبل الخادم تفعيل التطبيق قبل نشر الترحيل 0075.

```
node desktop/build.mjs alhadi --site-only
node mobile/offline/build.mjs alhadi      # mobile/dist/AlHadi-Center-<الإصدار>.apk
```

زِد `version` و`code` لنسخة `alhadi` في `mobile/offline/build.mjs` مع كل تحديث.
