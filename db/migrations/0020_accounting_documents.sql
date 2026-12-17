-- 0020: المستندات المحاسبية — المرحلة الثالثة من «كايروس للمحاسبة».
--   acc_parties              : العملاء والموردون (ذمم لكل طرف).
--   acc_tax_rules            : قواعد الضريبة (نسبة، مبيعات/مشتريات، شاملة أو غير شاملة).
--   acc_invoices + lines     : فاتورة بيع، مرتجع بيع، فاتورة شراء، مرتجع شراء — نقدي أو آجل.
--   acc_vouchers + allocations: سند قبض وسند صرف، مع تخصيص المبلغ على فواتير بعينها.
-- كل مستند يُرحَّل في معاملة واحدة: حركات المخزون (فيقيّمها محرك 0019: تكلفة المبيعات / المخزون)
-- + القيد المالي (الإيراد، الضريبة، الذمة أو الصندوق). المستندات للإلحاق فقط؛ التصحيح بمستند مرتجع أو سند.
-- الحسابات في قاعدة البيانات وحدها (مصدر واحد للأرقام)، والتقريب بخانات العملة الأساسية.

-- ═══════════════ 1) الأطراف ═══════════════
CREATE TABLE acc_parties (
  tenant_id          uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id                 uuid NOT NULL DEFAULT gen_random_uuid(),
  kind               text NOT NULL CHECK (kind IN ('customer', 'supplier', 'both')),
  code               text NOT NULL CHECK (code ~ '^[A-Za-z0-9_.-]{1,32}$'),
  name               text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 160),
  phone              text CHECK (phone IS NULL OR length(phone) <= 40),
  tax_number         text CHECK (tax_number IS NULL OR length(tax_number) <= 40),
  -- حد الائتمان للبيع الآجل (NULL = بلا حد)
  credit_limit       numeric(18, 4) CHECK (credit_limit IS NULL OR credit_limit >= 0),
  payment_terms_days integer NOT NULL DEFAULT 0 CHECK (payment_terms_days BETWEEN 0 AND 3650),
  is_active          boolean NOT NULL DEFAULT true,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT acc_parties_code_uk UNIQUE (tenant_id, code)
);
CREATE INDEX acc_parties_name_idx ON acc_parties (tenant_id, name);
CREATE TRIGGER acc_parties_touch BEFORE UPDATE ON acc_parties FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

-- ربط اختياري للمستندات التشغيلية القائمة بطرف (النص الحر الحالي يبقى كما هو)
ALTER TABLE receiving_orders ADD COLUMN party_id uuid;
ALTER TABLE receiving_orders ADD CONSTRAINT receiving_orders_party_fk FOREIGN KEY (tenant_id, party_id) REFERENCES acc_parties (tenant_id, id) ON DELETE RESTRICT;
ALTER TABLE rma_orders ADD COLUMN party_id uuid;
ALTER TABLE rma_orders ADD CONSTRAINT rma_orders_party_fk FOREIGN KEY (tenant_id, party_id) REFERENCES acc_parties (tenant_id, id) ON DELETE RESTRICT;
ALTER TABLE reservations ADD COLUMN party_id uuid;
ALTER TABLE reservations ADD CONSTRAINT reservations_party_fk FOREIGN KEY (tenant_id, party_id) REFERENCES acc_parties (tenant_id, id) ON DELETE RESTRICT;

-- ═══════════════ 2) الضرائب ═══════════════
CREATE TABLE acc_tax_rules (
  tenant_id          uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id                 uuid NOT NULL DEFAULT gen_random_uuid(),
  code               text NOT NULL CHECK (code ~ '^[A-Za-z0-9_.-]{1,32}$'),
  name               text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  scope              text NOT NULL CHECK (scope IN ('sales', 'purchase')),
  rate               numeric(7, 4) NOT NULL CHECK (rate >= 0 AND rate <= 100),
  -- السعر المُدخل يشمل الضريبة
  price_includes_tax boolean NOT NULL DEFAULT false,
  account_id         uuid NOT NULL,
  is_active          boolean NOT NULL DEFAULT true,
  created_at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, account_id) REFERENCES acc_accounts (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT acc_tax_rules_code_uk UNIQUE (tenant_id, code)
);

-- حساب الضريبة الافتراضي، والنسبة والنطاق ثابتان بعد الإنشاء (الفواتير تحفظ لقطة منهما)
CREATE OR REPLACE FUNCTION app.acc_tax_rule_rules() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  a acc_accounts%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.rate <> OLD.rate OR NEW.scope <> OLD.scope OR NEW.account_id <> OLD.account_id
                           OR NEW.price_includes_tax <> OLD.price_includes_tax OR NEW.code <> OLD.code) THEN
    RAISE EXCEPTION 'نسبة الضريبة ونطاقها وحسابها ثابتة؛ أنشئ قاعدة جديدة وأوقف القديمة' USING ERRCODE = 'W0024';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.account_id IS NULL THEN
      SELECT id INTO NEW.account_id FROM acc_accounts
       WHERE tenant_id = NEW.tenant_id AND system_key = CASE NEW.scope WHEN 'sales' THEN 'tax_output' ELSE 'tax_input' END;
    END IF;
    SELECT * INTO a FROM acc_accounts WHERE tenant_id = NEW.tenant_id AND id = NEW.account_id;
    IF NOT FOUND OR a.is_group OR NOT a.is_active THEN
      RAISE EXCEPTION 'حساب الضريبة يجب أن يكون حساباً فرعياً نشطاً' USING ERRCODE = 'W0024';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER acc_tax_rules_rules BEFORE INSERT OR UPDATE ON acc_tax_rules FOR EACH ROW EXECUTE FUNCTION app.acc_tax_rule_rules();

-- كتابة الأطراف والضرائب مباشرة من دور التطبيق، بحد أدنى «مدير» (يُفرض هنا لا في الواجهة فقط)
CREATE OR REPLACE FUNCTION app.acc_require_manager() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
BEGIN
  PERFORM app.acc_require_role('manager');
  RETURN NEW;
END
$$;
CREATE TRIGGER acc_parties_role BEFORE INSERT OR UPDATE ON acc_parties FOR EACH ROW EXECUTE FUNCTION app.acc_require_manager();
CREATE TRIGGER acc_tax_rules_role BEFORE INSERT OR UPDATE ON acc_tax_rules FOR EACH ROW EXECUTE FUNCTION app.acc_require_manager();

-- ═══════════════ 3) الطرف في أسطر القيود ═══════════════
ALTER TABLE acc_journal_lines ADD COLUMN party_id uuid;
ALTER TABLE acc_journal_lines ADD CONSTRAINT acc_journal_lines_party_fk
  FOREIGN KEY (tenant_id, party_id) REFERENCES acc_parties (tenant_id, id) ON DELETE RESTRICT;
CREATE INDEX acc_journal_lines_party_idx ON acc_journal_lines (tenant_id, party_id, account_id) WHERE party_id IS NOT NULL;

-- محرك الترحيل: مطابق لـ 0018 مع الطرف — سطر على حساب العملاء أو الموردين يشترط طرفاً من النوع المناسب.
CREATE OR REPLACE FUNCTION app.acc_insert_entry(
  p_entry_date      date,
  p_source_type     text,
  p_source_id       uuid,
  p_reference       text,
  p_memo            text,
  p_currency        text,
  p_exchange_rate   numeric,
  p_lines           jsonb,
  p_idempotency_key text,
  p_reverses        uuid,
  p_closed_policy   text,
  p_manual          boolean
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_tenant   uuid := app.acc_tenant();
  v_base     text;
  v_dec      int;
  v_fdec     int;
  v_currency text := nullif(upper(btrim(coalesce(p_currency, ''))), '');
  v_rate     numeric := p_exchange_rate;
  v_date     date := coalesce(p_entry_date, current_date);
  v_original date;
  v_lock     date;
  v_id       uuid;
  v_number   bigint;
  v_d        numeric;
  v_c        numeric;
  v_debit    numeric := 0;
  v_credit   numeric := 0;
  v_pkind    text;
  r          record;
  a          acc_accounts%ROWTYPE;
BEGIN
  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_id FROM acc_journal_entries WHERE tenant_id = v_tenant AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN v_id;
    END IF;
  END IF;

  SELECT base_currency INTO v_base FROM acc_settings WHERE tenant_id = v_tenant FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'إعدادات المحاسبة غير مهيأة لهذا المتجر' USING ERRCODE = 'W0024';
  END IF;
  v_dec := app.acc_currency_decimals(v_base);

  IF v_currency = v_base THEN
    v_currency := NULL;
  END IF;
  IF v_currency IS NULL THEN
    v_rate := NULL;
  ELSE
    IF v_currency !~ '^[A-Z]{3}$' THEN
      RAISE EXCEPTION 'رمز العملة «%» غير صالح', v_currency USING ERRCODE = 'W0024';
    END IF;
    IF v_rate IS NULL OR v_rate <= 0 THEN
      RAISE EXCEPTION 'سعر صرف % مطلوب ويجب أن يكون موجباً', v_currency USING ERRCODE = 'W0024';
    END IF;
    v_fdec := app.acc_currency_decimals(v_currency);
  END IF;

  v_lock := app.acc_lock_date();
  IF v_lock IS NOT NULL AND v_date <= v_lock THEN
    IF p_closed_policy = 'shift' THEN
      v_original := v_date;
      v_date := v_lock + 1;
    ELSE
      RAISE EXCEPTION 'الفترة المحاسبية مقفلة حتى %؛ اختر تاريخاً بعده', v_lock USING ERRCODE = 'W0022';
    END IF;
  END IF;

  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lines) < 2 THEN
    RAISE EXCEPTION 'القيد يحتاج سطرين على الأقل' USING ERRCODE = 'W0023';
  END IF;
  IF jsonb_array_length(p_lines) > 500 THEN
    RAISE EXCEPTION 'القيد يتجاوز 500 سطر' USING ERRCODE = 'W0024';
  END IF;

  FOR r IN
    SELECT x.account_id, x.debit, x.credit, x.amount_currency, x.party_id, o.n
      FROM jsonb_array_elements(p_lines) WITH ORDINALITY AS o(elem, n),
           LATERAL jsonb_to_record(o.elem) AS x(account_id uuid, debit numeric, credit numeric, amount_currency numeric, party_id uuid)
  LOOP
    SELECT * INTO a FROM acc_accounts WHERE tenant_id = v_tenant AND id = r.account_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'السطر %: الحساب غير موجود', r.n USING ERRCODE = 'W0024';
    END IF;
    IF a.is_group THEN
      RAISE EXCEPTION 'السطر %: «%» حساب تجميعي؛ رحّل على أحد حساباته الفرعية', r.n, a.name USING ERRCODE = 'W0024';
    END IF;
    IF p_manual AND NOT a.is_active THEN
      RAISE EXCEPTION 'السطر %: الحساب «%» موقوف', r.n, a.name USING ERRCODE = 'W0024';
    END IF;
    IF p_manual AND NOT a.allow_manual THEN
      RAISE EXCEPTION 'السطر %: «%» حساب رقابي تُرحّله المستندات تلقائياً ولا يقبل قيوداً يدوية', r.n, a.name
        USING ERRCODE = 'W0024';
    END IF;

    -- الذمم: كل سطر على حساب العملاء أو الموردين يخص طرفاً بعينه
    IF r.party_id IS NOT NULL THEN
      SELECT kind INTO v_pkind FROM acc_parties WHERE tenant_id = v_tenant AND id = r.party_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'السطر %: الطرف غير موجود', r.n USING ERRCODE = 'W0024';
      END IF;
    ELSE
      v_pkind := NULL;
    END IF;
    IF a.system_key IN ('receivable', 'payable') THEN
      IF v_pkind IS NULL THEN
        RAISE EXCEPTION 'السطر %: حساب «%» يحتاج عميلاً أو مورداً', r.n, a.name USING ERRCODE = 'W0024';
      END IF;
      IF (a.system_key = 'receivable' AND v_pkind = 'supplier') OR (a.system_key = 'payable' AND v_pkind = 'customer') THEN
        RAISE EXCEPTION 'السطر %: نوع الطرف لا يناسب حساب «%»', r.n, a.name USING ERRCODE = 'W0024';
      END IF;
    END IF;

    v_d := coalesce(r.debit, 0);
    v_c := coalesce(r.credit, 0);
    IF v_d < 0 OR v_c < 0 OR (v_d > 0) = (v_c > 0) THEN
      RAISE EXCEPTION 'السطر %: أدخل مبلغاً موجباً في المدين أو في الدائن (أحدهما فقط)', r.n USING ERRCODE = 'W0024';
    END IF;
    IF v_d <> round(v_d, v_dec) OR v_c <> round(v_c, v_dec) THEN
      RAISE EXCEPTION 'السطر %: المبلغ يتجاوز % خانات عشرية لعملة %', r.n, v_dec, v_base USING ERRCODE = 'W0024';
    END IF;

    IF v_currency IS NULL THEN
      IF r.amount_currency IS NOT NULL THEN
        RAISE EXCEPTION 'السطر %: مبلغ بعملة أجنبية في قيد بالعملة الأساسية', r.n USING ERRCODE = 'W0024';
      END IF;
    ELSIF r.amount_currency IS NULL THEN
      IF a.system_key IS DISTINCT FROM 'fx_difference' THEN
        RAISE EXCEPTION 'السطر %: المبلغ بعملة % مطلوب', r.n, v_currency USING ERRCODE = 'W0024';
      END IF;
    ELSE
      IF r.amount_currency = 0 OR (r.amount_currency > 0) <> (v_d > 0) THEN
        RAISE EXCEPTION 'السطر %: إشارة المبلغ الأجنبي يجب أن توافق الطرف (موجب للمدين وسالب للدائن)', r.n
          USING ERRCODE = 'W0024';
      END IF;
      IF r.amount_currency <> round(r.amount_currency, v_fdec) THEN
        RAISE EXCEPTION 'السطر %: المبلغ يتجاوز % خانات عشرية لعملة %', r.n, v_fdec, v_currency USING ERRCODE = 'W0024';
      END IF;
      IF round(abs(r.amount_currency) * v_rate, v_dec) <> v_d + v_c THEN
        RAISE EXCEPTION 'السطر %: المبلغ بالعملة الأساسية لا يساوي المبلغ الأجنبي × سعر الصرف', r.n USING ERRCODE = 'W0024';
      END IF;
    END IF;

    v_debit := v_debit + v_d;
    v_credit := v_credit + v_c;
  END LOOP;

  IF v_debit <> v_credit THEN
    RAISE EXCEPTION 'القيد غير متوازن: المدين % والدائن %', v_debit, v_credit USING ERRCODE = 'W0023';
  END IF;

  INSERT INTO acc_periods (tenant_id, starts_on, ends_on)
  VALUES (v_tenant, date_trunc('month', v_date::timestamp)::date,
          (date_trunc('month', v_date::timestamp) + interval '1 month - 1 day')::date)
  ON CONFLICT (tenant_id, starts_on) DO NOTHING;

  v_number := app.next_counter('acc_journal');
  INSERT INTO acc_journal_entries (
    tenant_id, number, entry_date, period_start, original_date, source_type, source_id, reference, memo,
    currency, exchange_rate, total, reverses_entry_id, idempotency_key, posted_by
  ) VALUES (
    v_tenant, v_number, v_date, date_trunc('month', v_date::timestamp)::date, v_original, p_source_type, p_source_id,
    nullif(btrim(p_reference), ''), nullif(btrim(p_memo), ''), v_currency, v_rate, v_debit, p_reverses,
    p_idempotency_key, app.current_user_id()
  ) RETURNING id INTO v_id;

  INSERT INTO acc_journal_lines (tenant_id, entry_id, line_no, account_id, debit, credit, amount_currency, location_id, memo, party_id)
  SELECT v_tenant, v_id, o.n, x.account_id, coalesce(x.debit, 0), coalesce(x.credit, 0),
         CASE WHEN v_currency IS NULL THEN NULL ELSE x.amount_currency END,
         x.location_id, nullif(btrim(x.memo), ''), x.party_id
    FROM jsonb_array_elements(p_lines) WITH ORDINALITY AS o(elem, n),
         LATERAL jsonb_to_record(o.elem) AS x(account_id uuid, debit numeric, credit numeric, amount_currency numeric,
                                              location_id uuid, memo text, party_id uuid);
  RETURN v_id;
END
$$;

-- ═══════════════ 4) الفواتير ═══════════════
ALTER TABLE stock_movements DROP CONSTRAINT stock_movements_document_type_check;
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_document_type_check
  CHECK (document_type IS NULL OR document_type IN ('receiving', 'rma', 'shipment', 'pick', 'cycle_count', 'task', 'invoice'));

CREATE TABLE acc_invoices (
  tenant_id           uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  id                  uuid NOT NULL DEFAULT gen_random_uuid(),
  kind                text NOT NULL CHECK (kind IN ('sale', 'sale_return', 'purchase', 'purchase_return')),
  number              bigint NOT NULL,
  -- رقم العرض: S-1 / SR-1 / P-1 / PR-1
  display_number      text NOT NULL,
  invoice_date        date NOT NULL,
  due_date            date,
  payment_mode        text NOT NULL CHECK (payment_mode IN ('cash', 'credit')),
  party_id            uuid,
  cash_account_id     uuid,
  location_id         uuid,
  original_invoice_id uuid,
  receiving_order_id  uuid,
  reference           text CHECK (reference IS NULL OR length(reference) <= 100),
  notes               text CHECK (notes IS NULL OR length(notes) <= 500),
  -- المجاميع بالعملة الأساسية: الإجمالي قبل الخصم، الخصم (شامل خصم السطور والفاتورة)، الصافي بلا ضريبة، الضريبة، المستحق
  gross_total         numeric(20, 4) NOT NULL,
  discount_total      numeric(20, 4) NOT NULL,
  net_total           numeric(20, 4) NOT NULL,
  tax_total           numeric(20, 4) NOT NULL,
  total               numeric(20, 4) NOT NULL CHECK (total > 0),
  idempotency_key     text CHECK (idempotency_key IS NULL OR length(idempotency_key) BETWEEN 1 AND 200),
  posted_by           text,
  posted_at           timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, party_id)            REFERENCES acc_parties (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, cash_account_id)     REFERENCES acc_accounts (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, location_id)         REFERENCES stock_locations (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, original_invoice_id) REFERENCES acc_invoices (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, receiving_order_id)  REFERENCES receiving_orders (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT acc_invoices_number_uk UNIQUE (tenant_id, kind, number),
  CONSTRAINT acc_invoices_idempotency_uk UNIQUE (tenant_id, idempotency_key),
  CONSTRAINT acc_invoices_settlement CHECK ((payment_mode = 'cash') = (cash_account_id IS NOT NULL)),
  CONSTRAINT acc_invoices_credit_party CHECK (payment_mode = 'cash' OR party_id IS NOT NULL)
);
CREATE INDEX acc_invoices_party_idx ON acc_invoices (tenant_id, party_id, invoice_date) WHERE party_id IS NOT NULL;
CREATE INDEX acc_invoices_date_idx ON acc_invoices (tenant_id, invoice_date DESC, number DESC);
CREATE INDEX acc_invoices_original_idx ON acc_invoices (tenant_id, original_invoice_id) WHERE original_invoice_id IS NOT NULL;

CREATE TABLE acc_invoice_lines (
  tenant_id          uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  id                 uuid NOT NULL DEFAULT gen_random_uuid(),
  invoice_id         uuid NOT NULL,
  line_no            integer NOT NULL CHECK (line_no > 0),
  variant_id         uuid NOT NULL,
  quantity           numeric(18, 4) NOT NULL CHECK (quantity > 0),
  unit_price         numeric(18, 4) NOT NULL CHECK (unit_price >= 0),
  -- لقطة الضريبة وقت الفاتورة
  tax_rule_id        uuid,
  tax_rate           numeric(7, 4) NOT NULL DEFAULT 0,
  price_includes_tax boolean NOT NULL DEFAULT false,
  gross_amount       numeric(20, 4) NOT NULL,   -- الكمية × السعر
  line_discount      numeric(20, 4) NOT NULL,   -- خصم السطر
  invoice_discount   numeric(20, 4) NOT NULL,   -- نصيبه من خصم الفاتورة
  pre_discount_net   numeric(20, 4) NOT NULL,   -- الصافي بلا ضريبة قبل الخصم
  net_amount         numeric(20, 4) NOT NULL,   -- الصافي بلا ضريبة بعد الخصم
  tax_amount         numeric(20, 4) NOT NULL,
  line_total         numeric(20, 4) NOT NULL,
  lot_code           text,
  serial_number      text,
  original_line_id   uuid,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, invoice_id)       REFERENCES acc_invoices (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, variant_id)       REFERENCES product_variants (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, tax_rule_id)      REFERENCES acc_tax_rules (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, original_line_id) REFERENCES acc_invoice_lines (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT acc_invoice_lines_no_uk UNIQUE (tenant_id, invoice_id, line_no)
);
CREATE INDEX acc_invoice_lines_original_idx ON acc_invoice_lines (tenant_id, original_line_id) WHERE original_line_id IS NOT NULL;

-- ═══════════════ 5) السندات ═══════════════
CREATE TABLE acc_vouchers (
  tenant_id          uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  id                 uuid NOT NULL DEFAULT gen_random_uuid(),
  kind               text NOT NULL CHECK (kind IN ('receipt', 'payment')),
  number             bigint NOT NULL,
  display_number     text NOT NULL,
  voucher_date       date NOT NULL,
  party_id           uuid,
  -- بلا طرف: الحساب المقابل (إيراد أو مصروف أو رأس مال…)
  counter_account_id uuid,
  cash_account_id    uuid NOT NULL,
  amount             numeric(20, 4) NOT NULL CHECK (amount > 0),
  reference          text CHECK (reference IS NULL OR length(reference) <= 100),
  memo               text CHECK (memo IS NULL OR length(memo) <= 500),
  idempotency_key    text CHECK (idempotency_key IS NULL OR length(idempotency_key) BETWEEN 1 AND 200),
  posted_by          text,
  posted_at          timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, party_id)           REFERENCES acc_parties (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, counter_account_id) REFERENCES acc_accounts (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, cash_account_id)    REFERENCES acc_accounts (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT acc_vouchers_number_uk UNIQUE (tenant_id, kind, number),
  CONSTRAINT acc_vouchers_idempotency_uk UNIQUE (tenant_id, idempotency_key),
  CONSTRAINT acc_vouchers_target CHECK ((party_id IS NULL) <> (counter_account_id IS NULL))
);
CREATE INDEX acc_vouchers_party_idx ON acc_vouchers (tenant_id, party_id, voucher_date) WHERE party_id IS NOT NULL;

CREATE TABLE acc_voucher_allocations (
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  voucher_id uuid NOT NULL,
  invoice_id uuid NOT NULL,
  amount     numeric(20, 4) NOT NULL CHECK (amount > 0),
  PRIMARY KEY (tenant_id, voucher_id, invoice_id),
  FOREIGN KEY (tenant_id, voucher_id) REFERENCES acc_vouchers (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, invoice_id) REFERENCES acc_invoices (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX acc_voucher_allocations_invoice_idx ON acc_voucher_allocations (tenant_id, invoice_id);

-- المستندات المرحّلة للإلحاق فقط (التصحيح بمرتجع أو سند)
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['acc_invoices', 'acc_invoice_lines', 'acc_vouchers', 'acc_voucher_allocations'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION app.acc_forbid_journal_mutation()', t || '_immutable', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION app.acc_forbid_journal_mutation()', t || '_no_truncate', t);
  END LOOP;
END
$$;

-- ═══════════════ 6) الأرصدة المفتوحة ═══════════════
-- المتبقي على فاتورة آجلة = المستحق − ما خُصص لها من سندات − مرتجعاتها الآجلة.
CREATE OR REPLACE FUNCTION app.acc_invoice_open_amount(p_invoice uuid) RETURNS numeric
LANGUAGE sql STABLE
AS $$
  SELECT CASE WHEN i.payment_mode = 'cash' THEN 0 ELSE
    i.total
    - coalesce((SELECT sum(amount) FROM acc_voucher_allocations a WHERE a.tenant_id = i.tenant_id AND a.invoice_id = i.id), 0)
    - coalesce((SELECT sum(r.total) FROM acc_invoices r
                 WHERE r.tenant_id = i.tenant_id AND r.original_invoice_id = i.id AND r.payment_mode = 'credit'), 0)
  END
    FROM acc_invoices i WHERE i.tenant_id = app.current_tenant_id() AND i.id = p_invoice
$$;

-- رصيد الطرف في حساب رقابي (موجب = مدين: على العميل؛ سالب = دائن: للمورد)
CREATE OR REPLACE FUNCTION app.acc_party_balance(p_party uuid, p_key text) RETURNS numeric
LANGUAGE sql STABLE
AS $$
  SELECT coalesce(sum(l.debit - l.credit), 0)
    FROM acc_journal_lines l
    JOIN acc_accounts a ON a.tenant_id = l.tenant_id AND a.id = l.account_id
   WHERE l.tenant_id = app.current_tenant_id() AND l.party_id = p_party AND a.system_key = p_key
$$;

-- ═══════════════ 7) ترحيل فاتورة ═══════════════
-- p_doc: {kind, date, payment_mode, party_id, cash_account_id, location_id, original_invoice_id, receiving_order_id,
--         discount, reference, notes, idempotency_key,
--         lines: [{variant_id, quantity, unit_price, discount, tax_rule_id, lot_code, serial_number, original_line_id}]}
-- الحساب لكل سطر: الإجمالي = round(الكمية × السعر) ؛ ثم خصم السطر ونصيبه من خصم الفاتورة (بالتناسب، والأخير يأخذ الباقي)؛
-- ثم الضريبة: الشاملة = round(المبلغ × ن ÷ (100+ن))، وغير الشاملة = round(الصافي × ن ÷ 100).
-- سطر المرتجع المرتبط بسطر أصلي يأخذ نصيبه من مبالغ الأصل بالتناسب (وآخر كمية متبقية تأخذ الباقي تماماً).
CREATE OR REPLACE FUNCTION app.acc_post_invoice(p_doc jsonb) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_tenant    uuid := app.acc_tenant();
  v_kind      text := p_doc ->> 'kind';
  v_mode      text := coalesce(p_doc ->> 'payment_mode', 'cash');
  v_party     uuid := nullif(p_doc ->> 'party_id', '')::uuid;
  v_cash      uuid := nullif(p_doc ->> 'cash_account_id', '')::uuid;
  v_loc       uuid := nullif(p_doc ->> 'location_id', '')::uuid;
  v_orig      uuid := nullif(p_doc ->> 'original_invoice_id', '')::uuid;
  v_ro        uuid := nullif(p_doc ->> 'receiving_order_id', '')::uuid;
  v_inv_disc  numeric := coalesce(nullif(p_doc ->> 'discount', '')::numeric, 0);
  v_key       text := nullif(p_doc ->> 'idempotency_key', '');
  v_is_sale   boolean;
  v_is_return boolean;
  v_dec       int;
  v_tz        text;
  v_date      date;
  v_due       date;
  v_lock      date;
  v_id        uuid := gen_random_uuid();
  v_number    bigint;
  v_display   text;
  v_party_row acc_parties%ROWTYPE;
  v_orig_row  acc_invoices%ROWTYPE;
  v_loc_row   stock_locations%ROWTYPE;
  v_acc       acc_accounts%ROWTYPE;
  v_rule      acc_tax_rules%ROWTYPE;
  v_ol        acc_invoice_lines%ROWTYPE;
  r           record;
  v_n         int := 0;
  v_base_sum  numeric := 0;
  v_alloc_sum numeric := 0;
  v_count     int;
  v_gross     numeric; v_ldisc numeric; v_after numeric; v_pre numeric; v_net numeric; v_tax numeric; v_alloc numeric;
  v_rem_q     numeric; v_rem record;
  v_gross_t   numeric := 0; v_disc_t numeric := 0; v_net_t numeric := 0; v_tax_t numeric := 0; v_pre_t numeric := 0;
  v_total     numeric;
  v_valued    numeric := 0;
  v_settle    uuid;
  v_settle_party uuid;
  v_lines     jsonb := '[]'::jsonb;
  v_occurred  timestamptz;
  v_mv_type   text;
  v_from      uuid;
  v_to        uuid;
  v_unit_cost numeric;
  v_sys       text;
  v_mv_ids    uuid[] := '{}';
  v_mv        uuid;
  v_ppv       numeric;
  v_ro_cost   numeric;
  v_ro_qty    numeric;
BEGIN
  PERFORM app.acc_require_role('manager');
  IF v_kind IS NULL OR v_kind NOT IN ('sale', 'sale_return', 'purchase', 'purchase_return') THEN
    RAISE EXCEPTION 'نوع الفاتورة غير معروف' USING ERRCODE = 'W0024';
  END IF;
  IF v_mode NOT IN ('cash', 'credit') THEN
    RAISE EXCEPTION 'طريقة الدفع: نقدي أو آجل' USING ERRCODE = 'W0024';
  END IF;
  IF v_key IS NOT NULL THEN
    SELECT id INTO v_id FROM acc_invoices WHERE tenant_id = v_tenant AND idempotency_key = v_key;
    IF FOUND THEN
      RETURN v_id;
    END IF;
    v_id := gen_random_uuid();
  END IF;
  v_is_sale := v_kind IN ('sale', 'sale_return');
  v_is_return := v_kind IN ('sale_return', 'purchase_return');

  SELECT app.acc_currency_decimals(base_currency), timezone INTO v_dec, v_tz FROM acc_settings WHERE tenant_id = v_tenant FOR SHARE;
  v_date := coalesce(nullif(p_doc ->> 'date', '')::date, app.acc_local_date(now()));
  v_lock := app.acc_lock_date();
  IF v_lock IS NOT NULL AND v_date <= v_lock THEN
    RAISE EXCEPTION 'الفترة المحاسبية مقفلة حتى %؛ اختر تاريخاً بعده', v_lock USING ERRCODE = 'W0022';
  END IF;
  v_occurred := (v_date + time '12:00') AT TIME ZONE v_tz;

  -- الأصل (للمرتجع)
  IF v_orig IS NOT NULL THEN
    IF NOT v_is_return THEN
      RAISE EXCEPTION 'الربط بفاتورة أصلية للمرتجعات فقط' USING ERRCODE = 'W0024';
    END IF;
    SELECT * INTO v_orig_row FROM acc_invoices WHERE tenant_id = v_tenant AND id = v_orig;
    IF NOT FOUND OR v_orig_row.kind <> (CASE v_kind WHEN 'sale_return' THEN 'sale' ELSE 'purchase' END) THEN
      RAISE EXCEPTION 'الفاتورة الأصلية غير موجودة أو من نوع آخر' USING ERRCODE = 'W0024';
    END IF;
    v_party := coalesce(v_party, v_orig_row.party_id);
    IF v_party IS DISTINCT FROM v_orig_row.party_id THEN
      RAISE EXCEPTION 'طرف المرتجع يجب أن يطابق طرف الفاتورة الأصلية' USING ERRCODE = 'W0024';
    END IF;
  END IF;

  -- الطرف
  IF v_party IS NOT NULL THEN
    SELECT * INTO v_party_row FROM acc_parties WHERE tenant_id = v_tenant AND id = v_party;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'الطرف غير موجود' USING ERRCODE = 'W0024';
    END IF;
    IF NOT v_party_row.is_active THEN
      RAISE EXCEPTION 'الطرف «%» موقوف', v_party_row.name USING ERRCODE = 'W0024';
    END IF;
    IF (v_is_sale AND v_party_row.kind = 'supplier') OR (NOT v_is_sale AND v_party_row.kind = 'customer') THEN
      RAISE EXCEPTION '«%» ليس %', v_party_row.name, CASE WHEN v_is_sale THEN 'عميلاً' ELSE 'مورداً' END USING ERRCODE = 'W0024';
    END IF;
  ELSIF v_mode = 'credit' THEN
    RAISE EXCEPTION 'الفاتورة الآجلة تحتاج %', CASE WHEN v_is_sale THEN 'عميلاً' ELSE 'مورداً' END USING ERRCODE = 'W0024';
  END IF;

  -- الصندوق أو البنك (نقدي)
  IF v_mode = 'cash' THEN
    SELECT * INTO v_acc FROM acc_accounts WHERE tenant_id = v_tenant AND id = v_cash;
    IF NOT FOUND OR v_acc.cash_kind IS NULL OR NOT v_acc.is_active THEN
      RAISE EXCEPTION 'اختر صندوقاً أو بنكاً نشطاً للدفع النقدي' USING ERRCODE = 'W0024';
    END IF;
  ELSE
    v_cash := NULL;
  END IF;

  -- أمر الاستلام (شراء بضاعة استُلمت مسبقاً: بلا حركات مخزون جديدة)
  IF v_ro IS NOT NULL THEN
    IF v_kind <> 'purchase' THEN
      RAISE EXCEPTION 'الربط بأمر استلام لفاتورة الشراء فقط' USING ERRCODE = 'W0024';
    END IF;
    PERFORM 1 FROM receiving_orders WHERE tenant_id = v_tenant AND id = v_ro;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'أمر الاستلام غير موجود' USING ERRCODE = 'W0024';
    END IF;
  ELSE
    SELECT * INTO v_loc_row FROM stock_locations WHERE tenant_id = v_tenant AND id = v_loc;
    IF NOT FOUND OR v_loc_row.is_virtual THEN
      RAISE EXCEPTION 'اختر الموقع المخزني للفاتورة' USING ERRCODE = 'W0024';
    END IF;
  END IF;

  IF v_inv_disc < 0 OR v_inv_disc <> round(v_inv_disc, v_dec) THEN
    RAISE EXCEPTION 'خصم الفاتورة غير صالح' USING ERRCODE = 'W0024';
  END IF;

  IF jsonb_typeof(p_doc -> 'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(p_doc -> 'lines') = 0 THEN
    RAISE EXCEPTION 'أضف صنفاً واحداً على الأقل' USING ERRCODE = 'W0024';
  END IF;
  IF jsonb_array_length(p_doc -> 'lines') > 300 THEN
    RAISE EXCEPTION 'الفاتورة تتجاوز 300 سطر' USING ERRCODE = 'W0024';
  END IF;

  -- ── المرور الأول: تحقق وحساب مبالغ كل سطر (جدول مؤقت للمعاملة) ──
  CREATE TEMP TABLE IF NOT EXISTS acc_invoice_calc (
    line_no int, variant_id uuid, quantity numeric, unit_price numeric, tax_rule_id uuid, tax_rate numeric,
    inclusive boolean, tax_account uuid, gross numeric, line_discount numeric, invoice_discount numeric,
    pre numeric, net numeric, tax numeric, lot_code text, serial_number text, original_line_id uuid
  ) ON COMMIT DROP;
  DELETE FROM acc_invoice_calc;

  FOR r IN
    SELECT x.*, o.n
      FROM jsonb_array_elements(p_doc -> 'lines') WITH ORDINALITY AS o(elem, n),
           LATERAL jsonb_to_record(o.elem) AS x(variant_id uuid, quantity numeric, unit_price numeric, discount numeric,
                                                tax_rule_id uuid, lot_code text, serial_number text, original_line_id uuid)
  LOOP
    IF r.quantity IS NULL OR r.quantity <= 0 THEN
      RAISE EXCEPTION 'السطر %: الكمية يجب أن تكون موجبة', r.n USING ERRCODE = 'W0024';
    END IF;

    IF r.original_line_id IS NOT NULL THEN
      IF v_orig IS NULL THEN
        RAISE EXCEPTION 'السطر %: اربط المرتجع بالفاتورة الأصلية', r.n USING ERRCODE = 'W0024';
      END IF;
      SELECT * INTO v_ol FROM acc_invoice_lines WHERE tenant_id = v_tenant AND id = r.original_line_id AND invoice_id = v_orig;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'السطر %: السطر الأصلي ليس من الفاتورة الأصلية', r.n USING ERRCODE = 'W0024';
      END IF;
      SELECT coalesce(sum(l.quantity), 0) AS q, coalesce(sum(l.gross_amount), 0) AS g, coalesce(sum(l.line_discount + l.invoice_discount), 0) AS d,
             coalesce(sum(l.pre_discount_net), 0) AS p, coalesce(sum(l.net_amount), 0) AS nt, coalesce(sum(l.tax_amount), 0) AS t
        INTO v_rem FROM acc_invoice_lines l WHERE l.tenant_id = v_tenant AND l.original_line_id = v_ol.id;
      v_rem_q := v_ol.quantity - v_rem.q - coalesce((SELECT sum(quantity) FROM acc_invoice_calc WHERE original_line_id = v_ol.id), 0);
      IF r.quantity > v_rem_q THEN
        RAISE EXCEPTION 'السطر %: الكمية المرتجعة (%) تتجاوز المتبقي من الفاتورة الأصلية (%)', r.n, trim_scale(r.quantity), trim_scale(v_rem_q)
          USING ERRCODE = 'W0024';
      END IF;
      IF r.quantity = v_rem_q AND NOT EXISTS (SELECT 1 FROM acc_invoice_calc WHERE original_line_id = v_ol.id) THEN
        v_gross := v_ol.gross_amount - v_rem.g;
        v_ldisc := v_ol.line_discount + v_ol.invoice_discount - v_rem.d;
        v_pre   := v_ol.pre_discount_net - v_rem.p;
        v_net   := v_ol.net_amount - v_rem.nt;
        v_tax   := v_ol.tax_amount - v_rem.t;
      ELSE
        v_gross := round(v_ol.gross_amount * r.quantity / v_ol.quantity, v_dec);
        v_ldisc := round((v_ol.line_discount + v_ol.invoice_discount) * r.quantity / v_ol.quantity, v_dec);
        v_pre   := round(v_ol.pre_discount_net * r.quantity / v_ol.quantity, v_dec);
        v_net   := round(v_ol.net_amount * r.quantity / v_ol.quantity, v_dec);
        v_tax   := round(v_ol.tax_amount * r.quantity / v_ol.quantity, v_dec);
      END IF;
      INSERT INTO acc_invoice_calc VALUES (r.n, v_ol.variant_id, r.quantity, v_ol.unit_price, v_ol.tax_rule_id, v_ol.tax_rate,
        v_ol.price_includes_tax, (SELECT account_id FROM acc_tax_rules WHERE tenant_id = v_tenant AND id = v_ol.tax_rule_id),
        v_gross, v_ldisc, 0, v_pre, v_net, v_tax, v_ol.lot_code, v_ol.serial_number, v_ol.id);
      CONTINUE;
    END IF;

    IF r.variant_id IS NULL OR NOT EXISTS (SELECT 1 FROM product_variants WHERE tenant_id = v_tenant AND id = r.variant_id) THEN
      RAISE EXCEPTION 'السطر %: الصنف غير موجود', r.n USING ERRCODE = 'W0024';
    END IF;
    IF r.unit_price IS NULL OR r.unit_price < 0 THEN
      RAISE EXCEPTION 'السطر %: السعر غير صالح', r.n USING ERRCODE = 'W0024';
    END IF;
    v_gross := round(r.quantity * r.unit_price, v_dec);
    v_ldisc := coalesce(r.discount, 0);
    IF v_ldisc < 0 OR v_ldisc > v_gross OR v_ldisc <> round(v_ldisc, v_dec) THEN
      RAISE EXCEPTION 'السطر %: الخصم بين صفر وإجمالي السطر', r.n USING ERRCODE = 'W0024';
    END IF;
    IF r.tax_rule_id IS NOT NULL THEN
      SELECT * INTO v_rule FROM acc_tax_rules WHERE tenant_id = v_tenant AND id = r.tax_rule_id;
      IF NOT FOUND OR NOT v_rule.is_active OR v_rule.scope <> (CASE WHEN v_is_sale THEN 'sales' ELSE 'purchase' END) THEN
        RAISE EXCEPTION 'السطر %: قاعدة الضريبة غير صالحة لهذا النوع من الفواتير', r.n USING ERRCODE = 'W0024';
      END IF;
    END IF;
    INSERT INTO acc_invoice_calc VALUES (r.n, r.variant_id, r.quantity, r.unit_price, r.tax_rule_id,
      CASE WHEN r.tax_rule_id IS NULL THEN 0 ELSE v_rule.rate END,
      CASE WHEN r.tax_rule_id IS NULL THEN false ELSE v_rule.price_includes_tax END,
      CASE WHEN r.tax_rule_id IS NULL THEN NULL ELSE v_rule.account_id END,
      v_gross, v_ldisc, 0, NULL, NULL, NULL, nullif(btrim(r.lot_code), ''), nullif(btrim(r.serial_number), ''), NULL);
  END LOOP;

  -- ── توزيع خصم الفاتورة على السطور غير المرتبطة بأصل، ثم الضريبة ──
  SELECT coalesce(sum(gross - line_discount), 0), count(*) INTO v_base_sum, v_count FROM acc_invoice_calc WHERE original_line_id IS NULL;
  IF v_inv_disc > v_base_sum THEN
    RAISE EXCEPTION 'خصم الفاتورة يتجاوز مجموعها' USING ERRCODE = 'W0024';
  END IF;
  FOR r IN SELECT * FROM acc_invoice_calc WHERE original_line_id IS NULL ORDER BY line_no LOOP
    v_n := v_n + 1;
    IF v_inv_disc = 0 THEN
      v_alloc := 0;
    ELSIF v_n = v_count THEN
      v_alloc := v_inv_disc - v_alloc_sum;
    ELSE
      v_alloc := round(v_inv_disc * (r.gross - r.line_discount) / nullif(v_base_sum, 0), v_dec);
    END IF;
    v_alloc_sum := v_alloc_sum + v_alloc;
    v_after := r.gross - r.line_discount - v_alloc;
    IF r.inclusive THEN
      v_tax := round(v_after * r.tax_rate / (100 + r.tax_rate), v_dec);
      v_net := v_after - v_tax;
      v_pre := r.gross - round(r.gross * r.tax_rate / (100 + r.tax_rate), v_dec);
    ELSE
      v_net := v_after;
      v_tax := round(v_net * r.tax_rate / 100, v_dec);
      v_pre := r.gross;
    END IF;
    UPDATE acc_invoice_calc SET invoice_discount = v_alloc, pre = v_pre, net = v_net, tax = v_tax WHERE line_no = r.line_no;
  END LOOP;

  SELECT coalesce(sum(gross), 0), coalesce(sum(line_discount + invoice_discount), 0), coalesce(sum(pre), 0),
         coalesce(sum(net), 0), coalesce(sum(tax), 0)
    INTO v_gross_t, v_disc_t, v_pre_t, v_net_t, v_tax_t FROM acc_invoice_calc;
  v_total := v_net_t + v_tax_t;
  IF v_total <= 0 THEN
    RAISE EXCEPTION 'مجموع الفاتورة يجب أن يكون موجباً' USING ERRCODE = 'W0024';
  END IF;

  -- حد الائتمان للبيع الآجل
  IF v_kind = 'sale' AND v_mode = 'credit' AND v_party_row.credit_limit IS NOT NULL
     AND app.acc_party_balance(v_party, 'receivable') + v_total > v_party_row.credit_limit THEN
    RAISE EXCEPTION 'الفاتورة تتجاوز حد ائتمان «%» (الحد %، الرصيد الحالي %)', v_party_row.name,
      trim_scale(v_party_row.credit_limit), trim_scale(app.acc_party_balance(v_party, 'receivable')) USING ERRCODE = 'W0024';
  END IF;
  IF v_mode = 'credit' THEN
    v_due := v_date + v_party_row.payment_terms_days;
  END IF;

  -- ── الرأس والسطور ──
  v_number := app.next_counter(CASE v_kind WHEN 'sale' THEN 'acc_sale' WHEN 'sale_return' THEN 'acc_sale_return'
                                           WHEN 'purchase' THEN 'acc_purchase' ELSE 'acc_purchase_return' END);
  v_display := CASE v_kind WHEN 'sale' THEN 'S-' WHEN 'sale_return' THEN 'SR-' WHEN 'purchase' THEN 'P-' ELSE 'PR-' END || v_number;
  INSERT INTO acc_invoices (tenant_id, id, kind, number, display_number, invoice_date, due_date, payment_mode, party_id,
                            cash_account_id, location_id, original_invoice_id, receiving_order_id, reference, notes,
                            gross_total, discount_total, net_total, tax_total, total, idempotency_key, posted_by)
  VALUES (v_tenant, v_id, v_kind, v_number, v_display, v_date, v_due, v_mode, v_party, v_cash,
          CASE WHEN v_ro IS NULL THEN v_loc END, v_orig, v_ro,
          nullif(btrim(p_doc ->> 'reference'), ''), nullif(btrim(p_doc ->> 'notes'), ''),
          v_gross_t, v_disc_t, v_net_t, v_tax_t, v_total, v_key, app.current_user_id());

  INSERT INTO acc_invoice_lines (tenant_id, invoice_id, line_no, variant_id, quantity, unit_price, tax_rule_id, tax_rate,
                                 price_includes_tax, gross_amount, line_discount, invoice_discount, pre_discount_net,
                                 net_amount, tax_amount, line_total, lot_code, serial_number, original_line_id)
  SELECT v_tenant, v_id, line_no, variant_id, quantity, unit_price, tax_rule_id, tax_rate, inclusive, gross,
         line_discount, invoice_discount, pre, net, tax, net + tax, lot_code, serial_number, original_line_id
    FROM acc_invoice_calc ORDER BY line_no;

  -- ── حركات المخزون (يقيّمها محرك 0019 ويرحّل قيد التكلفة) ──
  IF v_ro IS NULL THEN
    FOR r IN SELECT l.*, c.net AS calc_net FROM acc_invoice_lines l JOIN acc_invoice_calc c ON c.line_no = l.line_no
              WHERE l.tenant_id = v_tenant AND l.invoice_id = v_id ORDER BY l.line_no LOOP
      v_unit_cost := NULL;
      CASE v_kind
        WHEN 'sale' THEN
          v_mv_type := 'issue'; v_from := v_loc;
          SELECT id INTO v_to FROM stock_locations WHERE tenant_id = v_tenant AND kind = 'customer' ORDER BY created_at LIMIT 1;
        WHEN 'sale_return' THEN
          v_mv_type := 'return_in'; v_to := v_loc;
          SELECT id INTO v_from FROM stock_locations WHERE tenant_id = v_tenant AND kind = 'customer' ORDER BY created_at LIMIT 1;
          -- يعود بتكلفة بيعه الأصلية
          IF r.original_line_id IS NOT NULL THEN
            SELECT s.unit_cost INTO v_unit_cost FROM stock_movements m
              JOIN acc_stock_valuations s ON s.tenant_id = m.tenant_id AND s.movement_id = m.id
             WHERE m.tenant_id = v_tenant AND m.idempotency_key = 'acc-inv:' || r.original_line_id;
          END IF;
        WHEN 'purchase' THEN
          v_mv_type := 'receipt'; v_to := v_loc;
          SELECT id INTO v_from FROM stock_locations WHERE tenant_id = v_tenant AND kind = 'supplier' ORDER BY created_at LIMIT 1;
          v_unit_cost := round(r.calc_net / r.quantity, 4);
        ELSE
          v_mv_type := 'return_out'; v_from := v_loc;
          SELECT id INTO v_to FROM stock_locations WHERE tenant_id = v_tenant AND kind = 'supplier' ORDER BY created_at LIMIT 1;
      END CASE;
      INSERT INTO stock_movements (tenant_id, movement_type, variant_id, from_location_id, to_location_id, quantity,
                                   lot_code, serial_number, unit_cost, reference, note, idempotency_key, actor, occurred_at,
                                   document_type, document_id)
      VALUES (v_tenant, v_mv_type, r.variant_id, v_from, v_to, r.quantity, r.lot_code, r.serial_number, v_unit_cost,
              v_display, 'فاتورة ' || v_display, 'acc-inv:' || r.id, app.current_user_id(), v_occurred, 'invoice', v_id)
      RETURNING id INTO v_mv;
      v_mv_ids := v_mv_ids || v_mv;
    END LOOP;
    SELECT coalesce(sum(amount), 0) INTO v_valued FROM acc_stock_valuations WHERE tenant_id = v_tenant AND movement_id = ANY (v_mv_ids);
  ELSE
    -- شراء لبضاعة مستلمة: قيمتها كما قُيّمت عند الاستلام (متوسط تكلفة استلام الصنف في الأمر)، وإلا صافي الفاتورة
    FOR r IN SELECT * FROM acc_invoice_calc ORDER BY line_no LOOP
      SELECT sum(s.amount), sum(m.quantity) INTO v_ro_cost, v_ro_qty
        FROM stock_movements m JOIN acc_stock_valuations s ON s.tenant_id = m.tenant_id AND s.movement_id = m.id
       WHERE m.tenant_id = v_tenant AND m.document_type = 'receiving' AND m.document_id = v_ro
         AND m.variant_id = r.variant_id AND m.movement_type = 'receipt';
      v_valued := v_valued + CASE WHEN coalesce(v_ro_qty, 0) > 0 THEN round(r.quantity * v_ro_cost / v_ro_qty, v_dec) ELSE r.net END;
    END LOOP;
  END IF;

  -- ── القيد المالي ──
  IF v_mode = 'cash' THEN
    v_settle := v_cash;
    v_settle_party := NULL;
  ELSE
    SELECT id INTO v_settle FROM acc_accounts WHERE tenant_id = v_tenant AND system_key = CASE WHEN v_is_sale THEN 'receivable' ELSE 'payable' END;
    v_settle_party := v_party;
  END IF;

  IF v_is_sale THEN
    -- بيع: من ح/ الصندوق أو العميل (+ الخصم المسموح به) إلى ح/ المبيعات والضريبة. المرتجع عكسه على «مردودات المبيعات».
    v_lines := v_lines || jsonb_build_object('account_id', v_settle, 'party_id', v_settle_party,
                 CASE WHEN v_is_return THEN 'credit' ELSE 'debit' END, v_total);
    IF v_pre_t - v_net_t > 0 THEN
      v_lines := v_lines || jsonb_build_object('account_id', (SELECT id FROM acc_accounts WHERE tenant_id = v_tenant AND system_key = 'sales_discount'),
                   CASE WHEN v_is_return THEN 'credit' ELSE 'debit' END, v_pre_t - v_net_t);
    END IF;
    v_lines := v_lines || jsonb_build_object('account_id',
                 (SELECT id FROM acc_accounts WHERE tenant_id = v_tenant AND system_key = CASE WHEN v_is_return THEN 'sales_returns' ELSE 'sales' END),
                 CASE WHEN v_is_return THEN 'debit' ELSE 'credit' END, v_pre_t);
    FOR r IN SELECT tax_account, sum(tax) AS t FROM acc_invoice_calc WHERE tax > 0 GROUP BY tax_account LOOP
      v_lines := v_lines || jsonb_build_object('account_id', r.tax_account, CASE WHEN v_is_return THEN 'debit' ELSE 'credit' END, r.t);
    END LOOP;
  ELSE
    -- شراء: من ح/ مستلمة لم تُفوتر (بقيمة الاستلام) والضريبة إلى ح/ الصندوق أو المورد؛ والفرق إلى «فروقات أسعار الشراء».
    v_lines := v_lines || jsonb_build_object('account_id', v_settle, 'party_id', v_settle_party,
                 CASE WHEN v_is_return THEN 'debit' ELSE 'credit' END, v_total);
    IF v_valued > 0 THEN
      v_lines := v_lines || jsonb_build_object('account_id', (SELECT id FROM acc_accounts WHERE tenant_id = v_tenant AND system_key = 'grni'),
                   CASE WHEN v_is_return THEN 'credit' ELSE 'debit' END, v_valued);
    END IF;
    v_ppv := v_net_t - v_valued;
    IF v_ppv <> 0 THEN
      v_lines := v_lines || jsonb_build_object('account_id',
                   (SELECT id FROM acc_accounts WHERE tenant_id = v_tenant AND system_key = 'purchase_price_variance'),
                   CASE WHEN (v_ppv > 0) <> v_is_return THEN 'debit' ELSE 'credit' END, abs(v_ppv));
    END IF;
    FOR r IN SELECT tax_account, sum(tax) AS t FROM acc_invoice_calc WHERE tax > 0 GROUP BY tax_account LOOP
      v_lines := v_lines || jsonb_build_object('account_id', r.tax_account, CASE WHEN v_is_return THEN 'credit' ELSE 'debit' END, r.t);
    END LOOP;
  END IF;

  PERFORM app.acc_insert_entry(v_date, 'invoice', v_id, v_display,
    left(CASE v_kind WHEN 'sale' THEN 'فاتورة بيع ' WHEN 'sale_return' THEN 'مرتجع بيع ' WHEN 'purchase' THEN 'فاتورة شراء ' ELSE 'مرتجع شراء ' END
         || v_display || coalesce(' — ' || v_party_row.name, ''), 500),
    NULL, NULL, v_lines, NULL, NULL, 'reject', false);

  DELETE FROM acc_invoice_calc;
  RETURN v_id;
END
$$;

-- ═══════════════ 8) ترحيل سند ═══════════════
-- p_doc: {kind: receipt|payment, date, party_id | counter_account_id, cash_account_id, amount, reference, memo,
--         idempotency_key, allocations: [{invoice_id, amount}]}
-- قبض: من ح/ الصندوق إلى ح/ العميل (أو المقابل). صرف: من ح/ المورد (أو المقابل) إلى ح/ الصندوق.
CREATE OR REPLACE FUNCTION app.acc_post_voucher(p_doc jsonb) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_tenant  uuid := app.acc_tenant();
  v_kind    text := p_doc ->> 'kind';
  v_party   uuid := nullif(p_doc ->> 'party_id', '')::uuid;
  v_counter uuid := nullif(p_doc ->> 'counter_account_id', '')::uuid;
  v_cash    uuid := nullif(p_doc ->> 'cash_account_id', '')::uuid;
  v_amount  numeric := nullif(p_doc ->> 'amount', '')::numeric;
  v_key     text := nullif(p_doc ->> 'idempotency_key', '');
  v_dec     int;
  v_date    date;
  v_id      uuid;
  v_number  bigint;
  v_display text;
  p         acc_parties%ROWTYPE;
  a         acc_accounts%ROWTYPE;
  i         acc_invoices%ROWTYPE;
  v_target  uuid;
  v_key_acc text;
  v_alloc   numeric := 0;
  v_open    numeric;
  r         record;
BEGIN
  PERFORM app.acc_require_role('manager');
  IF v_kind IS NULL OR v_kind NOT IN ('receipt', 'payment') THEN
    RAISE EXCEPTION 'نوع السند: قبض أو صرف' USING ERRCODE = 'W0024';
  END IF;
  IF v_key IS NOT NULL THEN
    SELECT id INTO v_id FROM acc_vouchers WHERE tenant_id = v_tenant AND idempotency_key = v_key;
    IF FOUND THEN
      RETURN v_id;
    END IF;
  END IF;
  SELECT app.acc_currency_decimals(base_currency) INTO v_dec FROM acc_settings WHERE tenant_id = v_tenant FOR SHARE;
  v_date := coalesce(nullif(p_doc ->> 'date', '')::date, app.acc_local_date(now()));
  IF v_amount IS NULL OR v_amount <= 0 OR v_amount <> round(v_amount, v_dec) THEN
    RAISE EXCEPTION 'مبلغ السند غير صالح' USING ERRCODE = 'W0024';
  END IF;

  SELECT * INTO a FROM acc_accounts WHERE tenant_id = v_tenant AND id = v_cash;
  IF NOT FOUND OR a.cash_kind IS NULL OR NOT a.is_active THEN
    RAISE EXCEPTION 'اختر صندوقاً أو بنكاً نشطاً' USING ERRCODE = 'W0024';
  END IF;

  IF (v_party IS NULL) = (v_counter IS NULL) THEN
    RAISE EXCEPTION 'اختر عميلاً/مورداً أو حساباً مقابلاً (أحدهما)' USING ERRCODE = 'W0024';
  END IF;
  IF v_party IS NOT NULL THEN
    SELECT * INTO p FROM acc_parties WHERE tenant_id = v_tenant AND id = v_party;
    IF NOT FOUND OR NOT p.is_active THEN
      RAISE EXCEPTION 'الطرف غير موجود أو موقوف' USING ERRCODE = 'W0024';
    END IF;
    -- القبض من عميل، والصرف لمورد؛ والطرف «الاثنان معاً» يتبع نوع السند
    v_key_acc := CASE
      WHEN v_kind = 'receipt' AND p.kind IN ('customer', 'both') THEN 'receivable'
      WHEN v_kind = 'payment' AND p.kind IN ('supplier', 'both') THEN 'payable'
      WHEN p.kind = 'customer' THEN 'receivable'
      ELSE 'payable' END;
    SELECT id INTO v_target FROM acc_accounts WHERE tenant_id = v_tenant AND system_key = v_key_acc;
  ELSE
    SELECT * INTO a FROM acc_accounts WHERE tenant_id = v_tenant AND id = v_counter;
    IF NOT FOUND OR a.is_group OR NOT a.is_active OR NOT a.allow_manual OR a.id = v_cash THEN
      RAISE EXCEPTION 'الحساب المقابل يجب أن يكون حساباً فرعياً نشطاً غير رقابي وغير الصندوق نفسه' USING ERRCODE = 'W0024';
    END IF;
    v_target := v_counter;
  END IF;

  v_number := app.next_counter(CASE v_kind WHEN 'receipt' THEN 'acc_receipt' ELSE 'acc_payment' END);
  v_display := CASE v_kind WHEN 'receipt' THEN 'RV-' ELSE 'PV-' END || v_number;
  INSERT INTO acc_vouchers (tenant_id, kind, number, display_number, voucher_date, party_id, counter_account_id,
                            cash_account_id, amount, reference, memo, idempotency_key, posted_by)
  VALUES (v_tenant, v_kind, v_number, v_display, v_date, v_party, v_counter, v_cash, v_amount,
          nullif(btrim(p_doc ->> 'reference'), ''), nullif(btrim(p_doc ->> 'memo'), ''), v_key, app.current_user_id())
  RETURNING id INTO v_id;

  -- التخصيص على فواتير آجلة مفتوحة للطرف نفسه
  IF jsonb_typeof(p_doc -> 'allocations') = 'array' THEN
    FOR r IN SELECT x.invoice_id, x.amount FROM jsonb_to_recordset(p_doc -> 'allocations') AS x(invoice_id uuid, amount numeric) LOOP
      IF v_party IS NULL THEN
        RAISE EXCEPTION 'التخصيص على فواتير يحتاج طرفاً' USING ERRCODE = 'W0024';
      END IF;
      SELECT * INTO i FROM acc_invoices WHERE tenant_id = v_tenant AND id = r.invoice_id;
      IF NOT FOUND OR i.party_id IS DISTINCT FROM v_party OR i.payment_mode <> 'credit'
         OR i.kind <> (CASE v_kind WHEN 'receipt' THEN 'sale' ELSE 'purchase' END) THEN
        RAISE EXCEPTION 'الفاتورة غير مناسبة للتخصيص (طرف أو نوع أو طريقة دفع مختلفة)' USING ERRCODE = 'W0024';
      END IF;
      v_open := app.acc_invoice_open_amount(i.id);
      IF r.amount IS NULL OR r.amount <= 0 OR r.amount > v_open THEN
        RAISE EXCEPTION 'تخصيص % على الفاتورة % يتجاوز المتبقي (%)', trim_scale(r.amount), i.display_number, trim_scale(v_open)
          USING ERRCODE = 'W0024';
      END IF;
      INSERT INTO acc_voucher_allocations (tenant_id, voucher_id, invoice_id, amount) VALUES (v_tenant, v_id, i.id, r.amount);
      v_alloc := v_alloc + r.amount;
    END LOOP;
    IF v_alloc > v_amount THEN
      RAISE EXCEPTION 'مجموع التخصيص (%) يتجاوز مبلغ السند', trim_scale(v_alloc) USING ERRCODE = 'W0024';
    END IF;
  END IF;

  PERFORM app.acc_insert_entry(v_date, 'voucher', v_id, v_display,
    left(CASE v_kind WHEN 'receipt' THEN 'سند قبض ' ELSE 'سند صرف ' END || v_display
         || coalesce(' — ' || p.name, '') || coalesce(' — ' || nullif(btrim(p_doc ->> 'memo'), ''), ''), 500),
    NULL, NULL,
    jsonb_build_array(
      jsonb_build_object('account_id', CASE v_kind WHEN 'receipt' THEN v_cash ELSE v_target END, 'debit', v_amount,
                         'party_id', CASE WHEN v_kind = 'payment' THEN v_party END),
      jsonb_build_object('account_id', CASE v_kind WHEN 'receipt' THEN v_target ELSE v_cash END, 'credit', v_amount,
                         'party_id', CASE WHEN v_kind = 'receipt' THEN v_party END)),
    NULL, NULL, 'reject', false);
  RETURN v_id;
END
$$;

-- ═══════════════ 9) عزل المتاجر، الحراس، التدقيق، الصلاحيات ═══════════════
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['acc_parties', 'acc_tax_rules', 'acc_invoices', 'acc_invoice_lines', 'acc_vouchers', 'acc_voucher_allocations'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['acc_parties', 'acc_tax_rules', 'acc_invoices', 'acc_vouchers'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION app.require_active_trial()',
                   'a00_trial_' || t, t);
  END LOOP;
END
$$;

CREATE TRIGGER acc_parties_audit AFTER INSERT OR UPDATE ON acc_parties FOR EACH ROW EXECUTE FUNCTION app.audit_row();
CREATE TRIGGER acc_tax_rules_audit AFTER INSERT OR UPDATE ON acc_tax_rules FOR EACH ROW EXECUTE FUNCTION app.audit_row();

REVOKE EXECUTE ON FUNCTION app.acc_tax_rule_rules(), app.acc_require_manager() FROM PUBLIC;

GRANT SELECT ON acc_parties, acc_tax_rules, acc_invoices, acc_invoice_lines, acc_vouchers, acc_voucher_allocations TO warehouse_app;
GRANT INSERT (kind, code, name, phone, tax_number, credit_limit, payment_terms_days, tenant_id),
      UPDATE (name, phone, tax_number, credit_limit, payment_terms_days, is_active) ON acc_parties TO warehouse_app;
GRANT INSERT (tenant_id, code, name, scope, rate, price_includes_tax, account_id), UPDATE (name, is_active) ON acc_tax_rules TO warehouse_app;
GRANT UPDATE (party_id) ON receiving_orders, rma_orders, reservations TO warehouse_app;
GRANT EXECUTE ON FUNCTION
  app.acc_post_invoice(jsonb), app.acc_post_voucher(jsonb),
  app.acc_invoice_open_amount(uuid), app.acc_party_balance(uuid, text)
TO warehouse_app;
