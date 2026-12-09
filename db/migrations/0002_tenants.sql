-- 0002: المستأجرون (المتاجر). المتجر قد يفعّل أكثر من قطاع على نفس النواة.

CREATE TABLE tenants (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug           text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  name           text NOT NULL CHECK (length(btrim(name)) > 0),
  -- معرفات القطاعات المفعّلة (clothes / tools / homeware / ...) — تعريفها في Presets التطبيق.
  sectors        text[] NOT NULL CHECK (cardinality(sectors) >= 1),
  primary_sector text NOT NULL,
  settings       jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(settings) = 'object'),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tenants_primary_sector_enabled CHECK (primary_sector = ANY (sectors)),
  CONSTRAINT tenants_sector_ids_valid CHECK (array_to_string(sectors, ',') ~ '^[a-z_]+(,[a-z_]+)*$')
);

CREATE TRIGGER tenants_touch BEFORE UPDATE ON tenants
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();
