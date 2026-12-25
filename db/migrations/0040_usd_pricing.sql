-- 0040: التسعير بالدولار مع التحويل لعملة البيع بسعر صرف يحدّثه صاحب المتجر.
--   - product_variants.price_usd: السعر المرجعي بالدولار للنسخ «المربوطة» (NULL = سعر ثابت بعملة البيع كالمعتاد).
--   - fx_rates: سجل أسعار الصرف للإلحاق فقط (من ومتى) — آخر سطر هو السعر الحالي.
--   - تحديث السعر يعيد حساب أسعار النسخ المربوطة، وكل تغيير يُسجَّل في price_changes بمشغّل 0017.
-- (رقم الترحيل 0040 مقصود: أرقام 0025+ محجوزة لعمل تخصيص المتاجر الجاري.)

ALTER TABLE product_variants
  ADD COLUMN price_usd numeric(14, 4) CHECK (price_usd IS NULL OR price_usd >= 0);

CREATE TABLE fx_rates (
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id         uuid NOT NULL DEFAULT gen_random_uuid(),
  currency   text NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
  rate       numeric(18, 6) NOT NULL CHECK (rate > 0),
  round_to   numeric(14, 4) NOT NULL DEFAULT 1 CHECK (round_to > 0),
  set_by     text DEFAULT app.current_user_id(),
  set_at     timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX fx_rates_latest_idx ON fx_rates (tenant_id, currency, set_at DESC);

ALTER TABLE fx_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE fx_rates FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON fx_rates
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

CREATE OR REPLACE FUNCTION app.forbid_fx_rate_mutation() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'fx_rates is append-only' USING ERRCODE = 'W0004';
END
$$;
CREATE TRIGGER fx_rates_append_only BEFORE UPDATE OR DELETE ON fx_rates
  FOR EACH ROW EXECUTE FUNCTION app.forbid_fx_rate_mutation();
CREATE TRIGGER a00_trial_fx_rates BEFORE INSERT ON fx_rates
  FOR EACH ROW EXECUTE FUNCTION app.require_active_trial();

GRANT SELECT, INSERT ON fx_rates TO warehouse_app;
