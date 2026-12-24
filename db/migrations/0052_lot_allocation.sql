-- 0052: البيع (ومرتجع الشراء) لصنف متتبَّع بالتشغيلة دون تحديدها: توزَّع الكمية تلقائياً على تشغيلات الموقع
-- «الأقرب انتهاءً أولاً» (FEFO)، ويُقسَّم السطر وخصمه بالتناسب. كان هذا البيع يفشل من نقطة البيع والفواتير والعروض.
CREATE OR REPLACE FUNCTION app.acc_expand_lots(p_doc jsonb) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.acc_tenant();
  v_loc    uuid := nullif(p_doc ->> 'location_id', '')::uuid;
  v_dec    int;
  v_out    jsonb := '[]'::jsonb;
  v_line   jsonb;
  v_var    uuid;
  v_qty    numeric;
  v_disc   numeric;
  v_left   numeric;
  v_disc_left numeric;
  v_take   numeric;
  v_share  numeric;
  v_name   text;
  v_have   numeric;
  s        record;
  v_used   jsonb := '{}'::jsonb;  -- ما حُجز من كل تشغيلة في هذه الفاتورة (لسطرين من الصنف نفسه)
  v_key    text;
BEGIN
  IF coalesce(p_doc ->> 'kind', '') NOT IN ('sale', 'purchase_return') OR v_loc IS NULL
     OR nullif(p_doc ->> 'original_invoice_id', '') IS NOT NULL
     OR jsonb_typeof(p_doc -> 'lines') IS DISTINCT FROM 'array' THEN
    RETURN p_doc;
  END IF;
  SELECT app.acc_currency_decimals(base_currency) INTO v_dec FROM acc_settings WHERE tenant_id = v_tenant;

  FOR v_line IN SELECT value FROM jsonb_array_elements(p_doc -> 'lines') LOOP
    v_var := nullif(v_line ->> 'variant_id', '')::uuid;
    v_qty := nullif(v_line ->> 'quantity', '')::numeric;
    SELECT coalesce(v.name, t.name) INTO v_name FROM product_variants v
      JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
     WHERE v.tenant_id = v_tenant AND v.id = v_var AND t.track_lot AND NOT t.track_serial;
    IF NOT FOUND OR v_qty IS NULL OR v_qty <= 0 OR nullif(btrim(v_line ->> 'lot_code'), '') IS NOT NULL THEN
      v_out := v_out || jsonb_build_array(v_line);
      CONTINUE;
    END IF;
    v_disc := coalesce(nullif(v_line ->> 'discount', '')::numeric, 0);
    v_left := v_qty;
    v_disc_left := v_disc;
    FOR s IN
      SELECT lot_code, quantity FROM stock_items
       WHERE tenant_id = v_tenant AND variant_id = v_var AND location_id = v_loc AND lot_code IS NOT NULL AND quantity > 0
       ORDER BY expires_on NULLS LAST, updated_at
    LOOP
      EXIT WHEN v_left <= 0;
      v_key := v_var::text || '|' || s.lot_code;
      v_have := s.quantity - coalesce((v_used ->> v_key)::numeric, 0);
      CONTINUE WHEN v_have <= 0;
      v_take := least(v_have, v_left);
      v_left := v_left - v_take;
      v_share := CASE WHEN v_left <= 0 THEN v_disc_left ELSE round(v_disc * v_take / v_qty, v_dec) END;
      v_disc_left := v_disc_left - v_share;
      v_used := v_used || jsonb_build_object(v_key, coalesce((v_used ->> v_key)::numeric, 0) + v_take);
      v_out := v_out || jsonb_build_array(v_line || jsonb_build_object('quantity', v_take, 'lot_code', s.lot_code, 'discount', v_share));
    END LOOP;
    IF v_left > 0 THEN
      RAISE EXCEPTION 'المتوفر من «%» في هذا الموقع لا يكفي: ينقص %', v_name, trim_scale(v_left) USING ERRCODE = 'W0024';
    END IF;
  END LOOP;
  RETURN p_doc || jsonb_build_object('lines', v_out);
END
$$;

DO $patch$
DECLARE
  d      text := pg_get_functiondef('app.acc_post_invoice(jsonb)'::regprocedure);
  anchor text := 'PERFORM app.acc_require_doc_role(v_kind);';
BEGIN
  IF (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 1 THEN
    RAISE EXCEPTION 'acc_post_invoice: patch anchor must occur exactly once';
  END IF;
  EXECUTE replace(d, anchor, anchor || E'\n  p_doc := app.acc_expand_lots(p_doc);');
END
$patch$;

REVOKE EXECUTE ON FUNCTION app.acc_expand_lots(jsonb) FROM PUBLIC;
