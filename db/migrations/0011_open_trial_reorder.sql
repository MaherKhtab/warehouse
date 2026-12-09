-- 0011: إصدار المستودعات — كل الميزات مفتوحة في التجريبية، وحد إعادة الطلب للنسخ.
--
-- (1) إزالة أقفال الباقة من 0010: كانت تمنع في "trial" المستودع الرئيسي الثاني، والعضو الثالث، والتجميع.
--     القرار التجاري الآن: التجربة كاملة بلا قيود. عمود tenants.plan وطلبات الترقية والمسار الإداري تبقى
--     بنية تحتية للفوترة لاحقاً (تغيير الخطة ما زال للمالك فقط)، لكنها لا تقفل شيئاً.
DROP TRIGGER IF EXISTS stock_locations_plan_limit ON stock_locations;
DROP TRIGGER IF EXISTS memberships_plan_limit ON memberships;
DROP TRIGGER IF EXISTS stock_operations_plan_limit ON stock_operations;
DROP FUNCTION IF EXISTS app.enforce_warehouse_limit();
DROP FUNCTION IF EXISTS app.enforce_member_limit();
DROP FUNCTION IF EXISTS app.enforce_operation_plan();

-- (2) حد إعادة الطلب: تعريف على النسخة (ليس رصيداً)، فيُعدَّل مباشرة. NULL = بلا تنبيه.
--     الرصيد الذي يُقارن به يبقى محسوباً من stock_items (ناتج الدفتر) — لا تعديل للأرصدة هنا.
ALTER TABLE product_variants
  ADD COLUMN reorder_point numeric(18, 4) CHECK (reorder_point IS NULL OR reorder_point >= 0);

CREATE INDEX product_variants_reorder_idx ON product_variants (tenant_id) WHERE reorder_point IS NOT NULL;
-- الصلاحيات: UPDATE على product_variants ممنوحة مسبقاً لدور التطبيق (0006)، وRLS يعزلها بالمتجر.
