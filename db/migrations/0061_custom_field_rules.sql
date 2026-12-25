-- 0061: قواعد الخانة المخصصة: حدود وصيغة لقيمتها، وشرط لظهورها («تظهر فقط إذا الفئة = أغذية»).
-- المعنى يفرضه الخادم (src/core/field-rules.ts)؛ هنا الشكل فقط. القيم المحفوظة سابقاً لا تتغير.
ALTER TABLE tenant_custom_fields
  ADD COLUMN rules jsonb NOT NULL DEFAULT '{}'::jsonb
  CONSTRAINT tenant_custom_fields_rules_object CHECK (jsonb_typeof(rules) = 'object');
