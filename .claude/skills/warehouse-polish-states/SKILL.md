---
name: warehouse-polish-states
description: Visual consistency and UI states for the "المستودع" warehouse app — unified buttons, cards, tables, badges, notices, loading skeletons, empty states and error messages at commercial-product quality. Use when building or reviewing any screen, form, list or feedback message in this project.
---

# الاتساق والكمال البصري والحالات — "المستودع"

منتج يُباع: كل شاشة يجب أن تبدو جزءاً من نفس النظام، وكل حالة (تحميل، فراغ، خطأ، نجاح) مصممة لا متروكة.

## المكونات الموحّدة — استخدمها ولا تعِد اختراعها

| الحاجة | المكوّن | المصدر |
| --- | --- | --- |
| زر | `button.primary / brand / secondary / ghost / danger` × `size.sm / md` | `src/components/ui/styles.ts` |
| زر إرسال بحالة انتظار | `SubmitButton` | `ui/form.tsx` |
| عنوان صفحة | `PageHeader` (أيقونة + وصف + إجراءات) | `ui/layout.tsx` |
| حاوية | `Card` (عنوان، أيقونة، وصف، إجراء) | `ui/layout.tsx` |
| مؤشرات | `Stat` داخل `StatStrip` | `ui/kit.tsx` |
| جدول | `table.*` أو `DataTable` | `ui/kit.tsx` |
| حالة/نوع | `Badge tone` | `ui/kit.tsx` |
| رمز/كمية | `Code` / `Qty` | `ui/kit.tsx` |
| تنبيه داخل الصفحة | `Notice tone="info|success|warning|danger"` | `ui/layout.tsx` |
| نتيجة نموذج | `FormStatus` | `ui/form.tsx` |
| تبويب/اختيار نوع | `Segmented` | `ui/Segmented.tsx` |
| فراغ | `EmptyState icon` | `ui/layout.tsx` |
| تحميل | `Loading variant="split|table|list|stats"` (هياكل بنفس شكل الصفحة) | `ui/layout.tsx` |

## الأزرار

- **primary** (داكن): الإجراء الأساسي في النموذج. **brand** (كهرماني): إجراء واحد بارز في الشاشة كلها
  (طباعة، ابدأ التجربة). **secondary**: إجراءات مساندة (تصدير). **ghost**: روابط داخل البطاقات.
  **danger**: عكس/إزالة، دائماً مع تأكيد.
- كل زر: حالة `disabled` واضحة، ضغطة `active:scale-[0.98]` (تتوقف مع تقليل الحركة)، وحلقة تركيز كهرمانية.
- نص الزر فعل بالعربية ("تسجيل"، "طباعة 12 ملصقاً")، وأثناء الانتظار "جارٍ…" مع مؤشر.

## الحالات

| الحالة | القاعدة |
| --- | --- |
| تحميل | هيكل بنفس أبعاد المحتوى (لا قفز في التخطيط)، `aria-busy`، لمعة خفيفة، ونص مخفي "جارٍ التحميل" |
| فراغ | أيقونة + جملة تقول **ماذا تفعل الآن** ("سجّل أول استلام") |
| خطأ | `Notice danger` أو `FormStatus` بلغة بشرية من `error-messages.ts` (لا رموز تقنية)، والقيم المُدخلة تبقى |
| نجاح | قصير ومحدد ("تم تسجيل الحركة")، ويختفي النموذج إلى حالته الجاهزة للحركة التالية |
| دون اتصال | الشريط العلوي يقول الحالة بالكلمات واللون معاً، والعدد المعلّق ظاهر |

## الجداول والقوائم

رأس هادئ `bg-ink-50/80`، صفوف بفاصل `ink-900/5` وتلوين مرور خفيف، الأرقام في `Qty` بمحاذاة النهاية،
والجداول الطويلة إما مقسّمة (آخر 15 + "السجل الكامل") أو بارتفاع أقصى وتمرير داخلي مع رأس ملتصق.

## قائمة مراجعة "جاهز للبيع"

- [ ] لا `slate-*` ولا أزرار بأصناف يدوية خارج `styles.ts`.
- [ ] كل صفحة لها هيكل تحميل مطابق وحالة فراغ مفيدة.
- [ ] كل رسالة خطأ عربية مفهومة لموظف المخزن.
- [ ] لقطات 1440 و375 و360 بلا تمرير أفقي ولا نص مقطوع.
