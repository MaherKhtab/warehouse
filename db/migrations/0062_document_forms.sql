-- 0062: تخصيص ثلاثة نماذج أخرى لكل متجر: أمر الاستلام (receiving)، الحجز (reservation)، المرتجع (rma).
-- قيم خاناتها المخصصة في الجدول المستقل نفسه، بمفتاح أجنبي مركّب لكل مستند: لا قيمة تُربط بسجل متجر آخر.
ALTER TABLE tenant_field_settings
  DROP CONSTRAINT tenant_field_settings_form_check,
  ADD CONSTRAINT tenant_field_settings_form_check CHECK (form IN ('template', 'variant', 'location', 'receiving', 'reservation', 'rma'));
ALTER TABLE tenant_custom_fields
  DROP CONSTRAINT tenant_custom_fields_form_check,
  ADD CONSTRAINT tenant_custom_fields_form_check CHECK (form IN ('template', 'variant', 'location', 'receiving', 'reservation', 'rma'));

ALTER TABLE custom_field_values
  ADD COLUMN receiving_id uuid,
  ADD COLUMN reservation_id uuid,
  ADD COLUMN rma_id uuid,
  ADD FOREIGN KEY (tenant_id, receiving_id) REFERENCES receiving_orders (tenant_id, id) ON DELETE CASCADE,
  ADD FOREIGN KEY (tenant_id, reservation_id) REFERENCES reservations (tenant_id, id) ON DELETE CASCADE,
  ADD FOREIGN KEY (tenant_id, rma_id) REFERENCES rma_orders (tenant_id, id) ON DELETE CASCADE,
  DROP CONSTRAINT custom_field_values_one_record,
  ADD CONSTRAINT custom_field_values_one_record CHECK (num_nonnulls(template_id, variant_id, location_id, receiving_id, reservation_id, rma_id) = 1);
CREATE UNIQUE INDEX custom_field_values_receiving_uk   ON custom_field_values (tenant_id, field_id, receiving_id)   WHERE receiving_id IS NOT NULL;
CREATE UNIQUE INDEX custom_field_values_reservation_uk ON custom_field_values (tenant_id, field_id, reservation_id) WHERE reservation_id IS NOT NULL;
CREATE UNIQUE INDEX custom_field_values_rma_uk         ON custom_field_values (tenant_id, field_id, rma_id)         WHERE rma_id IS NOT NULL;
CREATE INDEX custom_field_values_receiving_idx   ON custom_field_values (tenant_id, receiving_id)   WHERE receiving_id IS NOT NULL;
CREATE INDEX custom_field_values_reservation_idx ON custom_field_values (tenant_id, reservation_id) WHERE reservation_id IS NOT NULL;
CREATE INDEX custom_field_values_rma_idx         ON custom_field_values (tenant_id, rma_id)         WHERE rma_id IS NOT NULL;

CREATE OR REPLACE FUNCTION app.check_custom_value() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_form   text;
  v_active boolean;
  v_type   text;
  v_record uuid;
BEGIN
  SELECT form, active, type INTO v_form, v_active, v_type
    FROM tenant_custom_fields WHERE tenant_id = NEW.tenant_id AND id = NEW.field_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'custom field not found for this store' USING ERRCODE = 'W0027';
  END IF;
  IF NOT v_active THEN
    RAISE EXCEPTION 'custom field is archived' USING ERRCODE = 'W0027';
  END IF;
  v_record := CASE v_form
    WHEN 'template' THEN NEW.template_id WHEN 'variant' THEN NEW.variant_id WHEN 'location' THEN NEW.location_id
    WHEN 'receiving' THEN NEW.receiving_id WHEN 'reservation' THEN NEW.reservation_id WHEN 'rma' THEN NEW.rma_id END;
  IF v_record IS NULL THEN
    RAISE EXCEPTION 'custom field belongs to form %', v_form USING ERRCODE = 'W0027';
  END IF;
  IF (v_type IN ('number', 'integer') AND jsonb_typeof(NEW.value) <> 'number')
     OR (v_type = 'boolean' AND jsonb_typeof(NEW.value) <> 'boolean')
     OR (v_type IN ('text', 'date', 'select') AND jsonb_typeof(NEW.value) <> 'string') THEN
    RAISE EXCEPTION 'custom value type mismatch (%)', v_type USING ERRCODE = 'W0027';
  END IF;
  RETURN NEW;
END
$$;
