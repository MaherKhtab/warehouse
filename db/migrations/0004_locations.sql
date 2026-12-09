-- 0004: المواقع المخزنية الشجرية (مستودع ← منطقة ← رف ← خانة) + مواقع افتراضية للقيد المزدوج.
-- المواقع الافتراضية (supplier / customer / adjustment / transit) هي الطرف المقابل لكل حركة،
-- فيبقى مجموع أرصدة كل نسخة عبر جميع المواقع صفراً دائماً.

CREATE TABLE stock_locations (
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id         uuid NOT NULL DEFAULT gen_random_uuid(),
  parent_id  uuid,
  code       text NOT NULL CHECK (code ~ '^[A-Za-z0-9_.-]{1,32}$'),
  name       text NOT NULL CHECK (length(btrim(name)) > 0),
  kind       text NOT NULL CHECK (kind IN (
               'warehouse', 'zone', 'shelf', 'bin',               -- فيزيائية
               'supplier', 'customer', 'adjustment', 'transit'     -- افتراضية
             )),
  is_virtual boolean GENERATED ALWAYS AS (kind IN ('supplier', 'customer', 'adjustment', 'transit')) STORED,
  path       text NOT NULL DEFAULT '',  -- مسار مادي محسوب: WH1/A/03
  depth      integer NOT NULL DEFAULT 0,
  is_active  boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, parent_id) REFERENCES stock_locations (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT stock_locations_code_uk UNIQUE (tenant_id, code)
);

CREATE INDEX stock_locations_parent_idx ON stock_locations (tenant_id, parent_id);
CREATE INDEX stock_locations_path_idx   ON stock_locations (tenant_id, path text_pattern_ops);

-- حساب path/depth من الأب. الأب ثابت بعد الإنشاء (يمنع الحلقات في هذه المرحلة).
CREATE OR REPLACE FUNCTION app.compute_location_path() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_parent stock_locations%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.parent_id IS DISTINCT FROM OLD.parent_id THEN
    RAISE EXCEPTION 'location parent is immutable' USING ERRCODE = 'W0007';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.code IS DISTINCT FROM OLD.code THEN
    RAISE EXCEPTION 'location code is immutable' USING ERRCODE = 'W0007';
  END IF;

  IF NEW.parent_id IS NULL THEN
    NEW.path := NEW.code;
    NEW.depth := 0;
  ELSE
    SELECT * INTO v_parent FROM stock_locations
     WHERE tenant_id = NEW.tenant_id AND id = NEW.parent_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'parent location not found' USING ERRCODE = '23503';
    END IF;
    IF v_parent.is_virtual THEN
      RAISE EXCEPTION 'virtual locations cannot have children' USING ERRCODE = 'W0007';
    END IF;
    NEW.path := v_parent.path || '/' || NEW.code;
    NEW.depth := v_parent.depth + 1;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER stock_locations_path
  BEFORE INSERT OR UPDATE ON stock_locations
  FOR EACH ROW EXECUTE FUNCTION app.compute_location_path();
