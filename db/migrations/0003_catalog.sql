-- 0003: الكتالوج — قالب المنتج المشترك والنسخ المتفرعة (تطبيع هجين).
-- الحقول الشائعة أعمدة صلبة مفهرسة B-tree، والخصائص القطاعية في JSONB واحد (attributes) بفهرس GIN.
-- التحقق من محتوى attributes يتم وفق قوالب الحقول في Presets التطبيق.

CREATE TABLE product_templates (
  tenant_id        uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id               uuid NOT NULL DEFAULT gen_random_uuid(),
  sector           text NOT NULL CHECK (sector ~ '^[a-z_]+$'),
  name             text NOT NULL CHECK (length(btrim(name)) > 0),
  category         text,
  brand            text,
  unit             text NOT NULL DEFAULT 'piece',
  base_price       numeric(14, 4) NOT NULL DEFAULT 0 CHECK (base_price >= 0),
  base_cost        numeric(14, 4) NOT NULL DEFAULT 0 CHECK (base_cost >= 0),
  status           text NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'archived')),
  -- أعلام التفعيل حسب القطاع
  allow_fractional boolean NOT NULL DEFAULT false,  -- كميات عشرية (متر، كغ)
  track_serial     boolean NOT NULL DEFAULT false,  -- رقم تسلسلي لكل قطعة
  track_lot        boolean NOT NULL DEFAULT false,  -- تشغيلة/صلاحية
  is_kit           boolean NOT NULL DEFAULT false,  -- طقم مكوّن من نسخ أخرى
  attributes       jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(attributes) = 'object'),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT product_templates_serial_not_fractional CHECK (NOT (track_serial AND allow_fractional))
);

CREATE INDEX product_templates_tenant_name_idx     ON product_templates (tenant_id, name);
CREATE INDEX product_templates_tenant_category_idx ON product_templates (tenant_id, category);
CREATE INDEX product_templates_tenant_sector_idx   ON product_templates (tenant_id, sector, status);
CREATE INDEX product_templates_attributes_gin      ON product_templates USING gin (attributes jsonb_path_ops);

CREATE TRIGGER product_templates_touch BEFORE UPDATE ON product_templates
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

-- القطاع يجب أن يكون مفعّلاً لدى المتجر.
CREATE OR REPLACE FUNCTION app.check_template_sector() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM tenants t WHERE t.id = NEW.tenant_id AND NEW.sector = ANY (t.sectors)
  ) THEN
    RAISE EXCEPTION 'sector "%" is not enabled for this tenant', NEW.sector USING ERRCODE = 'W0006';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER product_templates_sector_check
  BEFORE INSERT OR UPDATE OF sector ON product_templates
  FOR EACH ROW EXECUTE FUNCTION app.check_template_sector();

CREATE TABLE product_variants (
  tenant_id   uuid NOT NULL,
  id          uuid NOT NULL DEFAULT gen_random_uuid(),
  template_id uuid NOT NULL,
  sku         text NOT NULL CHECK (length(btrim(sku)) > 0),
  barcode     text,
  name        text,
  price       numeric(14, 4) CHECK (price IS NULL OR price >= 0),  -- NULL = يرث base_price
  cost        numeric(14, 4) CHECK (cost IS NULL OR cost >= 0),
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'archived')),
  attributes  jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(attributes) = 'object'),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  -- FK مركب يمنع ربط نسخة بقالب مستأجر آخر
  FOREIGN KEY (tenant_id, template_id) REFERENCES product_templates (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT product_variants_sku_uk UNIQUE (tenant_id, sku)
);

CREATE UNIQUE INDEX product_variants_barcode_uk  ON product_variants (tenant_id, barcode) WHERE barcode IS NOT NULL;
CREATE INDEX product_variants_template_idx       ON product_variants (tenant_id, template_id);
CREATE INDEX product_variants_status_idx         ON product_variants (tenant_id, status);
CREATE INDEX product_variants_price_idx          ON product_variants (tenant_id, price);
CREATE INDEX product_variants_attributes_gin     ON product_variants USING gin (attributes jsonb_path_ops);

CREATE TRIGGER product_variants_touch BEFORE UPDATE ON product_variants
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

-- مكونات الطقم (Kit / Assembly).
CREATE TABLE kit_components (
  tenant_id            uuid NOT NULL,
  kit_variant_id       uuid NOT NULL,
  component_variant_id uuid NOT NULL,
  quantity             numeric(18, 4) NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (tenant_id, kit_variant_id, component_variant_id),
  FOREIGN KEY (tenant_id, kit_variant_id) REFERENCES product_variants (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, component_variant_id) REFERENCES product_variants (tenant_id, id) ON DELETE RESTRICT,
  CHECK (kit_variant_id <> component_variant_id)
);
