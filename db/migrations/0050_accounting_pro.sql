-- 0050: «كايروس للمحاسبة» — الإصدار الاحترافي. يكمل الوحدة بما يحتاجه السوق السوري ولا يقدّمه المنافسون:
--   1) وضع الكاشير: الموظف يبيع ويقبض (اختياري لكل متجر، يقرّره المالك).
--   2) صناديق وبنوك بالعملات الأجنبية (دولار…): سندات بعملة الصندوق، صرافة/تحويل بين الصناديق، وإعادة تقييم بسعر اليوم.
--   3) الشيكات: واردة وصادرة، في الحافظة ← إيداع ← تحصيل أو ارتجاع، وتظهير شيك العميل للمورد.
--   4) التقسيط: جدول أقساط على فاتورة بيع آجلة، تُسدَّد بسندات القبض المخصصة للفاتورة.
--   5) عروض الأسعار: مسودة قابلة للتعديل والطباعة والإرسال، تتحول إلى فاتورة بضغطة.
--   6) الإقفال السنوي: ترحيل الإيرادات والمصروفات إلى الأرباح المحتجزة، مع إمكانية التراجع.
--   7) حارس: فاتورة الشراء المرتبطة بأمر استلام لا تتجاوز الكمية المستلمة.
-- (الترقيم 0050: الأرقام 0025–0049 محجوزة لعمل تخصيص المتاجر والتسعير بالدولار الجاري بالتوازي.)

-- ═══════════════ 0) مصادر القيود الجديدة ═══════════════
ALTER TABLE acc_journal_entries DROP CONSTRAINT acc_journal_entries_source_type_check;
ALTER TABLE acc_journal_entries ADD CONSTRAINT acc_journal_entries_source_type_check CHECK (source_type IN (
  'manual', 'reversal', 'opening', 'stock_movement', 'invoice', 'voucher', 'closing', 'cheque', 'exchange', 'revaluation'));

-- ═══════════════ 1) وضع الكاشير ═══════════════
ALTER TABLE acc_settings ADD COLUMN cashier_staff boolean NOT NULL DEFAULT false;

-- الحد الأدنى للدور حسب المستند: البيع والقبض من طرف متاحان للموظف إن فعّل المالك وضع الكاشير.
CREATE OR REPLACE FUNCTION app.acc_require_doc_role(p_doc text) RETURNS text
LANGUAGE plpgsql STABLE
AS $$
BEGIN
  IF p_doc IN ('sale', 'receipt')
     AND EXISTS (SELECT 1 FROM acc_settings WHERE tenant_id = app.current_tenant_id() AND cashier_staff) THEN
    RETURN app.acc_require_role('staff');
  END IF;
  RETURN app.acc_require_role('manager');
END
$$;

CREATE OR REPLACE FUNCTION app.acc_set_cashier_mode(p_on boolean) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
BEGIN
  PERFORM app.acc_require_role('owner');
  UPDATE acc_settings SET cashier_staff = coalesce(p_on, false) WHERE tenant_id = app.acc_tenant();
END
$$;

-- فاتورة البيع تتبع وضع الكاشير. ترقيع آلي لنص الدالة (0020) بدل نسخ 400 سطر: نقطة الربط يجب أن توجد مرة واحدة.
DO $patch$
DECLARE
  d      text := pg_get_functiondef('app.acc_post_invoice(jsonb)'::regprocedure);
  anchor text := 'PERFORM app.acc_require_role(''manager'');';
BEGIN
  IF (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 1 THEN
    RAISE EXCEPTION 'acc_post_invoice: patch anchor must occur exactly once';
  END IF;
  EXECUTE replace(d, anchor, 'PERFORM app.acc_require_doc_role(v_kind);');
END
$patch$;

-- ═══════════════ 2) الحسابات الجديدة: الشيكات ═══════════════
-- تُضاف لكل متجر (القائم والجديد) برمزها المفضل، أو بأول رمز حر تحت الحساب الأب إن كان مستخدماً.
CREATE OR REPLACE FUNCTION app.acc_ensure_pro_accounts(p_tenant uuid) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_prev   text := current_setting('app.current_tenant_id', true);
  v_prev_b text := current_setting('app.acc_bootstrap', true);
  v_parent acc_accounts%ROWTYPE;
  v_code   text;
  n        int;
  r        record;
BEGIN
  PERFORM set_config('app.current_tenant_id', p_tenant::text, true);
  PERFORM set_config('app.acc_bootstrap', 'on', true);
  FOR r IN
    SELECT * FROM (VALUES
      ('current_assets',      '117', 'شيكات برسم التحصيل (أوراق قبض)', 'cheques_receivable'),
      ('current_liabilities', '214', 'شيكات مستحقة الدفع (أوراق دفع)', 'cheques_payable')
    ) AS c(parent_key, code, name, key)
  LOOP
    CONTINUE WHEN EXISTS (SELECT 1 FROM acc_accounts WHERE tenant_id = p_tenant AND system_key = r.key);
    SELECT * INTO v_parent FROM acc_accounts WHERE tenant_id = p_tenant AND system_key = r.parent_key;
    CONTINUE WHEN NOT FOUND;
    v_code := r.code;
    n := 0;
    WHILE EXISTS (SELECT 1 FROM acc_accounts WHERE tenant_id = p_tenant AND code = v_code) LOOP
      n := n + 1;
      v_code := v_parent.code || (CASE WHEN n < 10 THEN '9' || n ELSE n::text END);
    END LOOP;
    INSERT INTO acc_accounts (tenant_id, parent_id, code, name, account_type, is_group, system_key, allow_manual)
    VALUES (p_tenant, v_parent.id, v_code, r.name, v_parent.account_type, false, r.key, false);
  END LOOP;
  PERFORM set_config('app.acc_bootstrap', coalesce(v_prev_b, 'off'), true);
  PERFORM set_config('app.current_tenant_id', coalesce(v_prev, ''), true);
END
$$;

CREATE OR REPLACE FUNCTION app.acc_on_tenant_created() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_prev text := current_setting('app.current_tenant_id', true);
BEGIN
  PERFORM app.acc_bootstrap_tenant(NEW.id);
  PERFORM app.acc_ensure_pro_accounts(NEW.id);
  PERFORM set_config('app.current_tenant_id', NEW.id::text, true);
  PERFORM app.acc_ensure_scrap_location(NEW.id);
  PERFORM set_config('app.current_tenant_id', coalesce(v_prev, ''), true);
  RETURN NULL;
END
$$;

-- المتاجر القائمة (ومنها المنتهية تجربتها: تهيئة آلية بلا حارس القراءة فقط).
-- المرور على tenants لا acc_settings: دور الترحيل في الإنتاج ليس Superuser، وacc_settings تحت FORCE RLS بلا سياق متجر.
ALTER TABLE acc_accounts DISABLE TRIGGER a00_trial_acc_accounts;
DO $$
DECLARE
  t uuid;
BEGIN
  FOR t IN SELECT id FROM tenants LOOP
    PERFORM app.acc_ensure_pro_accounts(t);
  END LOOP;
END
$$;
ALTER TABLE acc_accounts ENABLE TRIGGER a00_trial_acc_accounts;

-- ═══════════════ 3) الصناديق بالعملات الأجنبية ═══════════════
-- عملة الصندوق/البنك (NULL = العملة الأساسية). كل حركة على صندوق أجنبي تحمل مبلغه بعملته (amount_currency)،
-- فرصيده بعملته = مجموع amount_currency، وقيمته بالعملة الأساسية = مجموع المدين − الدائن (تصححها إعادة التقييم).
ALTER TABLE acc_accounts ADD COLUMN currency text CHECK (currency IS NULL OR currency ~ '^[A-Z]{3}$');
ALTER TABLE acc_accounts ADD CONSTRAINT acc_accounts_currency_cash CHECK (currency IS NULL OR cash_kind IS NOT NULL);

CREATE OR REPLACE FUNCTION app.acc_freeze_account_currency() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.currency IS DISTINCT FROM OLD.currency THEN
    RAISE EXCEPTION 'عملة الصندوق ثابتة بعد إنشائه' USING ERRCODE = 'W0024';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER acc_accounts_currency_frozen BEFORE UPDATE OF currency ON acc_accounts
  FOR EACH ROW EXECUTE FUNCTION app.acc_freeze_account_currency();

-- صندوق أو بنك جديد (المالك): تحت «الصندوق والنقدية» أو «البنوك» بأول رمز متاح، بعملة أساسية أو أجنبية.
CREATE OR REPLACE FUNCTION app.acc_create_cash_account(p_name text, p_kind text, p_currency text DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.acc_tenant();
  v_base   text;
  v_cur    text := nullif(upper(btrim(coalesce(p_currency, ''))), '');
  v_parent acc_accounts%ROWTYPE;
  v_code   text;
  n        int := 0;
  v_id     uuid;
BEGIN
  PERFORM app.acc_require_role('owner');
  IF p_kind IS NULL OR p_kind NOT IN ('cash', 'bank') THEN
    RAISE EXCEPTION 'النوع: صندوق أو بنك' USING ERRCODE = 'W0024';
  END IF;
  IF p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'اسم الصندوق مطلوب (حتى 120 حرفاً)' USING ERRCODE = 'W0024';
  END IF;
  SELECT base_currency INTO v_base FROM acc_settings WHERE tenant_id = v_tenant;
  IF v_cur = v_base THEN
    v_cur := NULL;
  END IF;
  IF v_cur IS NOT NULL AND v_cur !~ '^[A-Z]{3}$' THEN
    RAISE EXCEPTION 'رمز العملة «%» غير صالح', v_cur USING ERRCODE = 'W0024';
  END IF;
  SELECT * INTO v_parent FROM acc_accounts
   WHERE tenant_id = v_tenant AND system_key = CASE p_kind WHEN 'cash' THEN 'cash_boxes' ELSE 'banks' END;
  LOOP
    n := n + 1;
    v_code := v_parent.code || n;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM acc_accounts WHERE tenant_id = v_tenant AND code = v_code);
  END LOOP;
  INSERT INTO acc_accounts (tenant_id, parent_id, code, name, account_type, is_group, allow_manual, cash_kind, currency)
  VALUES (v_tenant, v_parent.id, v_code, btrim(p_name), 'asset', false, true, p_kind, v_cur)
  RETURNING id INTO v_id;
  RETURN v_id;
END
$$;

-- حارس: الصندوق الأجنبي لا يقبل إلا قيوداً بعملته ومعها المبلغ الأجنبي (عدا إعادة التقييم التي تصحح قيمته فقط).
CREATE OR REPLACE FUNCTION app.acc_guard_currency_line() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  a acc_accounts%ROWTYPE;
  e acc_journal_entries%ROWTYPE;
BEGIN
  SELECT * INTO a FROM acc_accounts WHERE tenant_id = NEW.tenant_id AND id = NEW.account_id;
  IF a.currency IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT * INTO e FROM acc_journal_entries WHERE tenant_id = NEW.tenant_id AND id = NEW.entry_id;
  IF e.source_type = 'revaluation' THEN
    IF NEW.amount_currency IS NOT NULL THEN
      RAISE EXCEPTION 'إعادة التقييم تصحح القيمة بالعملة الأساسية فقط' USING ERRCODE = 'W0024';
    END IF;
    RETURN NEW;
  END IF;
  IF e.currency IS DISTINCT FROM a.currency OR NEW.amount_currency IS NULL THEN
    RAISE EXCEPTION '«%» صندوق بعملة %؛ استخدم سنداً أو تحويلاً بعملة الصندوق', a.name, a.currency USING ERRCODE = 'W0024';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER acc_journal_lines_currency_guard BEFORE INSERT ON acc_journal_lines
  FOR EACH ROW EXECUTE FUNCTION app.acc_guard_currency_line();

-- رصيد صندوق بعملته وبالعملة الأساسية حتى تاريخ
CREATE OR REPLACE FUNCTION app.acc_cash_balances(p_account uuid, p_as_of date DEFAULT NULL)
RETURNS TABLE (foreign_balance numeric, base_balance numeric)
LANGUAGE sql STABLE
AS $$
  SELECT coalesce(sum(l.amount_currency), 0), coalesce(sum(l.debit - l.credit), 0)
    FROM acc_journal_lines l
    JOIN acc_journal_entries e ON e.tenant_id = l.tenant_id AND e.id = l.entry_id
   WHERE l.tenant_id = app.current_tenant_id() AND l.account_id = p_account
     AND (p_as_of IS NULL OR e.entry_date <= p_as_of)
$$;

-- ── السندات بعملة الصندوق ──
ALTER TABLE acc_vouchers ADD COLUMN currency text CHECK (currency IS NULL OR currency ~ '^[A-Z]{3}$');
ALTER TABLE acc_vouchers ADD COLUMN exchange_rate numeric(20, 10) CHECK (exchange_rate IS NULL OR exchange_rate > 0);
ALTER TABLE acc_vouchers ADD COLUMN amount_currency numeric(20, 4) CHECK (amount_currency IS NULL OR amount_currency > 0);
ALTER TABLE acc_vouchers ADD CONSTRAINT acc_vouchers_currency_fields
  CHECK ((currency IS NULL) = (exchange_rate IS NULL) AND (currency IS NULL) = (amount_currency IS NULL));

-- مطابق لـ 0020 مع: وضع الكاشير، والصندوق الأجنبي (المبلغ بعملة الصندوق × سعر الصرف = المبلغ الأساسي).
-- p_doc: {kind, date, party_id | counter_account_id, cash_account_id, amount (بعملة الصندوق), exchange_rate (للأجنبي),
--         reference, memo, idempotency_key, allocations: [{invoice_id, amount (بالعملة الأساسية)}]}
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
  v_rate    numeric := round(nullif(p_doc ->> 'exchange_rate', '')::numeric, 10);
  v_key     text := nullif(p_doc ->> 'idempotency_key', '');
  v_dec     int;
  v_fdec    int;
  v_cur     text;
  v_fx      numeric;
  v_date    date;
  v_id      uuid;
  v_number  bigint;
  v_display text;
  p         acc_parties%ROWTYPE;
  a         acc_accounts%ROWTYPE;
  c         acc_accounts%ROWTYPE;
  i         acc_invoices%ROWTYPE;
  v_target  uuid;
  v_key_acc text;
  v_alloc   numeric := 0;
  v_each    numeric;
  v_open    numeric;
  r         record;
BEGIN
  PERFORM app.acc_require_doc_role(CASE WHEN v_party IS NOT NULL THEN v_kind ELSE 'other' END);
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

  SELECT * INTO c FROM acc_accounts WHERE tenant_id = v_tenant AND id = v_cash;
  IF NOT FOUND OR c.cash_kind IS NULL OR NOT c.is_active THEN
    RAISE EXCEPTION 'اختر صندوقاً أو بنكاً نشطاً' USING ERRCODE = 'W0024';
  END IF;
  v_cur := c.currency;
  IF v_cur IS NULL THEN
    v_rate := NULL;
    IF v_amount IS NULL OR v_amount <= 0 OR v_amount <> round(v_amount, v_dec) THEN
      RAISE EXCEPTION 'مبلغ السند غير صالح' USING ERRCODE = 'W0024';
    END IF;
  ELSE
    v_fdec := app.acc_currency_decimals(v_cur);
    IF v_amount IS NULL OR v_amount <= 0 OR v_amount <> round(v_amount, v_fdec) THEN
      RAISE EXCEPTION 'مبلغ السند بعملة % غير صالح', v_cur USING ERRCODE = 'W0024';
    END IF;
    IF v_rate IS NULL OR v_rate <= 0 THEN
      RAISE EXCEPTION 'سعر صرف % مطلوب ويجب أن يكون موجباً', v_cur USING ERRCODE = 'W0024';
    END IF;
    v_fx := v_amount;
    v_amount := round(v_fx * v_rate, v_dec);
    IF v_amount <= 0 THEN
      RAISE EXCEPTION 'المبلغ بالعملة الأساسية صفر؛ راجع سعر الصرف' USING ERRCODE = 'W0024';
    END IF;
  END IF;

  IF (v_party IS NULL) = (v_counter IS NULL) THEN
    RAISE EXCEPTION 'اختر عميلاً/مورداً أو حساباً مقابلاً (أحدهما)' USING ERRCODE = 'W0024';
  END IF;
  IF v_party IS NOT NULL THEN
    SELECT * INTO p FROM acc_parties WHERE tenant_id = v_tenant AND id = v_party;
    IF NOT FOUND OR NOT p.is_active THEN
      RAISE EXCEPTION 'الطرف غير موجود أو موقوف' USING ERRCODE = 'W0024';
    END IF;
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
    IF a.currency IS NOT NULL OR (a.cash_kind IS NOT NULL AND v_cur IS NOT NULL) THEN
      RAISE EXCEPTION 'للنقل بين الصناديق استخدم «تحويل بين الصناديق»' USING ERRCODE = 'W0024';
    END IF;
    v_target := v_counter;
  END IF;

  v_number := app.next_counter(CASE v_kind WHEN 'receipt' THEN 'acc_receipt' ELSE 'acc_payment' END);
  v_display := CASE v_kind WHEN 'receipt' THEN 'RV-' ELSE 'PV-' END || v_number;
  INSERT INTO acc_vouchers (tenant_id, kind, number, display_number, voucher_date, party_id, counter_account_id,
                            cash_account_id, amount, currency, exchange_rate, amount_currency, reference, memo,
                            idempotency_key, posted_by)
  VALUES (v_tenant, v_kind, v_number, v_display, v_date, v_party, v_counter, v_cash, v_amount, v_cur, v_rate, v_fx,
          nullif(btrim(p_doc ->> 'reference'), ''), nullif(btrim(p_doc ->> 'memo'), ''), v_key, app.current_user_id())
  RETURNING id INTO v_id;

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
      -- بلا مبلغ: يُخصَّص الأقل من باقي السند والمتبقي على الفاتورة (للسند الأجنبي المبلغ الأساسي يُعرف هنا فقط)
      v_each := coalesce(r.amount, least(v_amount - v_alloc, v_open));
      IF v_each <= 0 OR v_each > v_open THEN
        RAISE EXCEPTION 'تخصيص % على الفاتورة % يتجاوز المتبقي (%)', trim_scale(v_each), i.display_number, trim_scale(v_open)
          USING ERRCODE = 'W0024';
      END IF;
      INSERT INTO acc_voucher_allocations (tenant_id, voucher_id, invoice_id, amount) VALUES (v_tenant, v_id, i.id, v_each);
      v_alloc := v_alloc + v_each;
    END LOOP;
    IF v_alloc > v_amount THEN
      RAISE EXCEPTION 'مجموع التخصيص (%) يتجاوز مبلغ السند', trim_scale(v_alloc) USING ERRCODE = 'W0024';
    END IF;
  END IF;

  PERFORM app.acc_insert_entry(v_date, 'voucher', v_id, v_display,
    left(CASE v_kind WHEN 'receipt' THEN 'سند قبض ' ELSE 'سند صرف ' END || v_display
         || coalesce(' — ' || p.name, '') || coalesce(' — ' || nullif(btrim(p_doc ->> 'memo'), ''), '')
         || CASE WHEN v_cur IS NOT NULL THEN ' — ' || trim_scale(v_fx) || ' ' || v_cur || ' × ' || trim_scale(v_rate) ELSE '' END, 500),
    v_cur, v_rate,
    jsonb_build_array(
      jsonb_build_object('account_id', CASE v_kind WHEN 'receipt' THEN v_cash ELSE v_target END, 'debit', v_amount,
                         'amount_currency', v_fx,
                         'party_id', CASE WHEN v_kind = 'payment' THEN v_party END),
      jsonb_build_object('account_id', CASE v_kind WHEN 'receipt' THEN v_target ELSE v_cash END, 'credit', v_amount,
                         'amount_currency', -v_fx,
                         'party_id', CASE WHEN v_kind = 'receipt' THEN v_party END)),
    NULL, NULL, 'reject', false);
  RETURN v_id;
END
$$;

-- ── التحويل بين الصناديق والصرافة ──
-- p_doc: {date, from_account_id, to_account_id, from_amount, to_amount, reference, memo}
--   أساسي ← أساسي: المبلغان متساويان.
--   أجنبي ← نفس العملة: ينتقل المبلغ الأجنبي بقيمته الدفترية (متوسط قيمة الصندوق المرسل).
--   أساسي ↔ أجنبي (صرافة): السعر = المبلغ الأساسي ÷ المبلغ الأجنبي؛ فرق السعر عن القيمة الدفترية تلتقطه إعادة التقييم.
CREATE OR REPLACE FUNCTION app.acc_post_cash_transfer(p_doc jsonb) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.acc_tenant();
  f        acc_accounts%ROWTYPE;
  t        acc_accounts%ROWTYPE;
  v_fa     numeric := nullif(p_doc ->> 'from_amount', '')::numeric;
  v_ta     numeric := nullif(p_doc ->> 'to_amount', '')::numeric;
  v_dec    int;
  v_date   date;
  v_cur    text;
  v_rate   numeric;
  v_base   numeric;
  v_fx     numeric;
  v_F      numeric;
  v_B      numeric;
  v_memo   text;
BEGIN
  PERFORM app.acc_require_role('manager');
  SELECT app.acc_currency_decimals(base_currency) INTO v_dec FROM acc_settings WHERE tenant_id = v_tenant FOR SHARE;
  v_date := coalesce(nullif(p_doc ->> 'date', '')::date, app.acc_local_date(now()));
  SELECT * INTO f FROM acc_accounts WHERE tenant_id = v_tenant AND id = nullif(p_doc ->> 'from_account_id', '')::uuid;
  SELECT * INTO t FROM acc_accounts WHERE tenant_id = v_tenant AND id = nullif(p_doc ->> 'to_account_id', '')::uuid;
  IF f.id IS NULL OR t.id IS NULL OR f.cash_kind IS NULL OR t.cash_kind IS NULL OR NOT f.is_active OR NOT t.is_active THEN
    RAISE EXCEPTION 'اختر صندوقين أو بنكين نشطين' USING ERRCODE = 'W0024';
  END IF;
  IF f.id = t.id THEN
    RAISE EXCEPTION 'الصندوق المرسل والمستقبل متطابقان' USING ERRCODE = 'W0024';
  END IF;
  IF v_fa IS NULL OR v_fa <= 0 THEN
    RAISE EXCEPTION 'المبلغ المحوَّل يجب أن يكون موجباً' USING ERRCODE = 'W0024';
  END IF;
  IF v_fa <> round(v_fa, app.acc_currency_decimals(coalesce(f.currency, 'XXX'))) AND f.currency IS NOT NULL
     OR f.currency IS NULL AND v_fa <> round(v_fa, v_dec) THEN
    RAISE EXCEPTION 'المبلغ المحوَّل يتجاوز خانات عملته' USING ERRCODE = 'W0024';
  END IF;

  IF f.currency IS NOT DISTINCT FROM t.currency THEN
    IF v_ta IS NOT NULL AND v_ta <> v_fa THEN
      RAISE EXCEPTION 'التحويل بين صندوقين بالعملة نفسها: المبلغ المستلم يساوي المرسل' USING ERRCODE = 'W0024';
    END IF;
    IF f.currency IS NULL THEN
      v_base := v_fa;
    ELSE
      v_cur := f.currency;
      v_fx := v_fa;
      SELECT foreign_balance, base_balance INTO v_F, v_B FROM app.acc_cash_balances(f.id);
      IF v_F < v_fx THEN
        RAISE EXCEPTION 'رصيد «%» (% %) لا يكفي', f.name, trim_scale(v_F), v_cur USING ERRCODE = 'W0024';
      END IF;
      v_base := CASE WHEN v_F = v_fx THEN v_B ELSE round(v_fx * v_B / v_F, v_dec) END;
      IF v_base <= 0 THEN
        RAISE EXCEPTION 'قيمة الصندوق الدفترية غير موجبة؛ أعد تقييمه أولاً' USING ERRCODE = 'W0024';
      END IF;
    END IF;
  ELSIF f.currency IS NULL OR t.currency IS NULL THEN
    IF v_ta IS NULL OR v_ta <= 0 THEN
      RAISE EXCEPTION 'أدخل المبلغ المستلم بعملة الصندوق المستقبل' USING ERRCODE = 'W0024';
    END IF;
    v_cur := coalesce(f.currency, t.currency);
    IF f.currency IS NULL THEN
      v_base := v_fa; v_fx := v_ta;
    ELSE
      v_base := v_ta; v_fx := v_fa;
      SELECT foreign_balance INTO v_F FROM app.acc_cash_balances(f.id);
      IF v_F < v_fx THEN
        RAISE EXCEPTION 'رصيد «%» (% %) لا يكفي', f.name, trim_scale(v_F), v_cur USING ERRCODE = 'W0024';
      END IF;
    END IF;
    IF v_base <> round(v_base, v_dec) OR v_fx <> round(v_fx, app.acc_currency_decimals(v_cur)) THEN
      RAISE EXCEPTION 'المبلغ يتجاوز خانات عملته' USING ERRCODE = 'W0024';
    END IF;
  ELSE
    RAISE EXCEPTION 'التحويل بين عملتين أجنبيتين مختلفتين غير مدعوم؛ حوّل عبر صندوق بالعملة الأساسية' USING ERRCODE = 'W0024';
  END IF;

  IF v_cur IS NOT NULL THEN
    v_rate := round(v_base / v_fx, 10);
    IF round(v_fx * v_rate, v_dec) <> v_base THEN
      RAISE EXCEPTION 'تعذر اشتقاق سعر صرف دقيق لهذين المبلغين؛ عدّل أحدهما قليلاً' USING ERRCODE = 'W0024';
    END IF;
  END IF;

  v_memo := left('تحويل من «' || f.name || '» إلى «' || t.name || '»'
                 || CASE WHEN v_cur IS NOT NULL THEN ' — ' || trim_scale(v_fx) || ' ' || v_cur || ' بسعر ' || trim_scale(v_rate) ELSE '' END
                 || coalesce(' — ' || nullif(btrim(p_doc ->> 'memo'), ''), ''), 500);
  RETURN app.acc_insert_entry(v_date, 'exchange', NULL, coalesce(nullif(btrim(p_doc ->> 'reference'), ''), 'TR'), v_memo,
    v_cur, v_rate,
    jsonb_build_array(
      jsonb_build_object('account_id', t.id, 'debit', v_base, 'amount_currency', v_fx),
      jsonb_build_object('account_id', f.id, 'credit', v_base, 'amount_currency', -v_fx)),
    NULL, NULL, 'reject', false);
END
$$;

-- ── إعادة التقييم بسعر اليوم ──
CREATE TABLE acc_revaluations (
  tenant_id     uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  id            uuid NOT NULL DEFAULT gen_random_uuid(),
  currency      text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  rate          numeric(20, 10) NOT NULL CHECK (rate > 0),
  revalued_on   date NOT NULL,
  entry_id      uuid,
  posted_by     text,
  posted_at     timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, entry_id) REFERENCES acc_journal_entries (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX acc_revaluations_latest_idx ON acc_revaluations (tenant_id, currency, posted_at DESC);

-- كل صناديق العملة: القيمة الأساسية = الرصيد الأجنبي × السعر، والفرق إلى «فروقات صرف العملات».
CREATE OR REPLACE FUNCTION app.acc_revalue_currency(p_currency text, p_rate numeric, p_date date DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.acc_tenant();
  v_cur    text := upper(btrim(coalesce(p_currency, '')));
  v_rate   numeric := round(p_rate, 10);
  v_dec    int;
  v_base   text;
  v_date   date;
  v_lines  jsonb := '[]'::jsonb;
  v_net    numeric := 0;
  v_diff   numeric;
  v_entry  uuid;
  r        record;
BEGIN
  PERFORM app.acc_require_role('manager');
  SELECT base_currency, app.acc_currency_decimals(base_currency) INTO v_base, v_dec FROM acc_settings WHERE tenant_id = v_tenant FOR SHARE;
  IF v_cur !~ '^[A-Z]{3}$' OR v_cur = v_base THEN
    RAISE EXCEPTION 'اختر عملة أجنبية' USING ERRCODE = 'W0024';
  END IF;
  IF v_rate IS NULL OR v_rate <= 0 THEN
    RAISE EXCEPTION 'سعر الصرف يجب أن يكون موجباً' USING ERRCODE = 'W0024';
  END IF;
  v_date := coalesce(p_date, app.acc_local_date(now()));
  FOR r IN
    SELECT a.id, b.foreign_balance, b.base_balance
      FROM acc_accounts a, LATERAL app.acc_cash_balances(a.id, v_date) b
     WHERE a.tenant_id = v_tenant AND a.currency = v_cur
     ORDER BY a.code
  LOOP
    v_diff := round(r.foreign_balance * v_rate, v_dec) - r.base_balance;
    CONTINUE WHEN v_diff = 0;
    v_lines := v_lines || jsonb_build_object('account_id', r.id, CASE WHEN v_diff > 0 THEN 'debit' ELSE 'credit' END, abs(v_diff));
    v_net := v_net + v_diff;
  END LOOP;
  IF jsonb_array_length(v_lines) > 0 THEN
    IF v_net <> 0 THEN
      v_lines := v_lines || jsonb_build_object('account_id',
        (SELECT id FROM acc_accounts WHERE tenant_id = v_tenant AND system_key = 'fx_difference'),
        CASE WHEN v_net > 0 THEN 'credit' ELSE 'debit' END, abs(v_net));
    END IF;
    v_entry := app.acc_insert_entry(v_date, 'revaluation', NULL, 'FX-' || v_cur,
      'إعادة تقييم صناديق ' || v_cur || ' بسعر ' || trim_scale(v_rate), NULL, NULL, v_lines, NULL, NULL, 'reject', false);
  END IF;
  INSERT INTO acc_revaluations (tenant_id, currency, rate, revalued_on, entry_id, posted_by)
  VALUES (v_tenant, v_cur, v_rate, v_date, v_entry, app.current_user_id());
  RETURN v_entry;
END
$$;

-- ═══════════════ 4) الشيكات ═══════════════
CREATE TABLE acc_cheques (
  tenant_id       uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  id              uuid NOT NULL DEFAULT gen_random_uuid(),
  direction       text NOT NULL CHECK (direction IN ('in', 'out')),
  number          bigint NOT NULL,
  -- رقم داخلي: CR-1 (وارد) / CP-1 (صادر)
  display_number  text NOT NULL,
  cheque_number   text NOT NULL CHECK (length(btrim(cheque_number)) BETWEEN 1 AND 40),
  bank_name       text CHECK (bank_name IS NULL OR length(bank_name) <= 80),
  party_id        uuid NOT NULL,
  amount          numeric(20, 4) NOT NULL CHECK (amount > 0),
  issue_date      date NOT NULL,
  due_date        date NOT NULL,
  -- وارد: portfolio ← deposited ← cleared | bounced، أو endorsed. صادر: issued ← cleared | cancelled.
  status          text NOT NULL CHECK (status IN ('portfolio', 'deposited', 'cleared', 'bounced', 'endorsed', 'issued', 'cancelled')),
  bank_account_id uuid,
  endorsed_to     uuid,
  memo            text CHECK (memo IS NULL OR length(memo) <= 500),
  idempotency_key text CHECK (idempotency_key IS NULL OR length(idempotency_key) BETWEEN 1 AND 200),
  created_by      text,
  created_at      timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at      timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, party_id)        REFERENCES acc_parties (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, endorsed_to)     REFERENCES acc_parties (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, bank_account_id) REFERENCES acc_accounts (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT acc_cheques_number_uk UNIQUE (tenant_id, direction, number),
  CONSTRAINT acc_cheques_idempotency_uk UNIQUE (tenant_id, idempotency_key),
  CONSTRAINT acc_cheques_status_direction CHECK (
    (direction = 'in'  AND status IN ('portfolio', 'deposited', 'cleared', 'bounced', 'endorsed')) OR
    (direction = 'out' AND status IN ('issued', 'cleared', 'cancelled')))
);
CREATE INDEX acc_cheques_due_idx ON acc_cheques (tenant_id, status, due_date);
CREATE INDEX acc_cheques_party_idx ON acc_cheques (tenant_id, party_id);

CREATE TABLE acc_cheque_events (
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  id         uuid NOT NULL DEFAULT gen_random_uuid(),
  cheque_id  uuid NOT NULL,
  event      text NOT NULL CHECK (event IN ('registered', 'deposited', 'cleared', 'bounced', 'endorsed', 'cancelled')),
  event_date date NOT NULL,
  entry_id   uuid,
  actor      text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, cheque_id) REFERENCES acc_cheques (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, entry_id)  REFERENCES acc_journal_entries (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX acc_cheque_events_cheque_idx ON acc_cheque_events (tenant_id, cheque_id, created_at);

CREATE OR REPLACE FUNCTION app.acc_system_account(p_key text) RETURNS uuid
LANGUAGE sql STABLE
AS $$
  SELECT id FROM acc_accounts WHERE tenant_id = app.current_tenant_id() AND system_key = p_key
$$;

-- p_doc: {direction: in|out, cheque_number, bank_name, party_id, amount, issue_date, due_date, memo, idempotency_key}
-- وارد: من ح/ شيكات برسم التحصيل إلى ح/ العميل. صادر: من ح/ المورد إلى ح/ شيكات مستحقة الدفع.
CREATE OR REPLACE FUNCTION app.acc_register_cheque(p_doc jsonb) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.acc_tenant();
  v_dir    text := p_doc ->> 'direction';
  v_party  uuid := nullif(p_doc ->> 'party_id', '')::uuid;
  v_amount numeric := nullif(p_doc ->> 'amount', '')::numeric;
  v_key    text := nullif(p_doc ->> 'idempotency_key', '');
  v_issue  date;
  v_due    date;
  v_dec    int;
  p        acc_parties%ROWTYPE;
  v_id     uuid := gen_random_uuid();
  v_number bigint;
  v_display text;
  v_entry  uuid;
  v_memo   text;
BEGIN
  PERFORM app.acc_require_role('manager');
  IF v_dir IS NULL OR v_dir NOT IN ('in', 'out') THEN
    RAISE EXCEPTION 'اتجاه الشيك: وارد أو صادر' USING ERRCODE = 'W0024';
  END IF;
  IF v_key IS NOT NULL THEN
    SELECT id INTO v_entry FROM acc_cheques WHERE tenant_id = v_tenant AND idempotency_key = v_key;
    IF FOUND THEN
      RETURN v_entry;
    END IF;
  END IF;
  SELECT app.acc_currency_decimals(base_currency) INTO v_dec FROM acc_settings WHERE tenant_id = v_tenant FOR SHARE;
  IF v_amount IS NULL OR v_amount <= 0 OR v_amount <> round(v_amount, v_dec) THEN
    RAISE EXCEPTION 'مبلغ الشيك غير صالح' USING ERRCODE = 'W0024';
  END IF;
  IF nullif(btrim(p_doc ->> 'cheque_number'), '') IS NULL THEN
    RAISE EXCEPTION 'رقم الشيك مطلوب' USING ERRCODE = 'W0024';
  END IF;
  v_issue := coalesce(nullif(p_doc ->> 'issue_date', '')::date, app.acc_local_date(now()));
  v_due := nullif(p_doc ->> 'due_date', '')::date;
  IF v_due IS NULL THEN
    RAISE EXCEPTION 'تاريخ استحقاق الشيك مطلوب' USING ERRCODE = 'W0024';
  END IF;
  SELECT * INTO p FROM acc_parties WHERE tenant_id = v_tenant AND id = v_party;
  IF NOT FOUND OR NOT p.is_active THEN
    RAISE EXCEPTION 'الطرف غير موجود أو موقوف' USING ERRCODE = 'W0024';
  END IF;
  IF (v_dir = 'in' AND p.kind = 'supplier') OR (v_dir = 'out' AND p.kind = 'customer') THEN
    RAISE EXCEPTION '«%» ليس %', p.name, CASE v_dir WHEN 'in' THEN 'عميلاً' ELSE 'مورداً' END USING ERRCODE = 'W0024';
  END IF;

  v_number := app.next_counter(CASE v_dir WHEN 'in' THEN 'acc_cheque_in' ELSE 'acc_cheque_out' END);
  v_display := CASE v_dir WHEN 'in' THEN 'CR-' ELSE 'CP-' END || v_number;
  INSERT INTO acc_cheques (tenant_id, id, direction, number, display_number, cheque_number, bank_name, party_id, amount,
                           issue_date, due_date, status, memo, idempotency_key, created_by)
  VALUES (v_tenant, v_id, v_dir, v_number, v_display, btrim(p_doc ->> 'cheque_number'), nullif(btrim(p_doc ->> 'bank_name'), ''),
          v_party, v_amount, v_issue, v_due, CASE v_dir WHEN 'in' THEN 'portfolio' ELSE 'issued' END,
          nullif(btrim(p_doc ->> 'memo'), ''), v_key, app.current_user_id());

  v_memo := left(CASE v_dir WHEN 'in' THEN 'شيك وارد ' ELSE 'شيك صادر ' END || v_display || ' رقم ' || btrim(p_doc ->> 'cheque_number')
                 || ' — ' || p.name || ' — يستحق ' || v_due, 500);
  v_entry := app.acc_insert_entry(v_issue, 'cheque', v_id, v_display, v_memo, NULL, NULL,
    CASE v_dir WHEN 'in' THEN jsonb_build_array(
      jsonb_build_object('account_id', app.acc_system_account('cheques_receivable'), 'debit', v_amount),
      jsonb_build_object('account_id', app.acc_system_account('receivable'), 'credit', v_amount, 'party_id', v_party))
    ELSE jsonb_build_array(
      jsonb_build_object('account_id', app.acc_system_account('payable'), 'debit', v_amount, 'party_id', v_party),
      jsonb_build_object('account_id', app.acc_system_account('cheques_payable'), 'credit', v_amount)) END,
    NULL, NULL, 'reject', false);
  INSERT INTO acc_cheque_events (tenant_id, cheque_id, event, event_date, entry_id, actor)
  VALUES (v_tenant, v_id, 'registered', v_issue, v_entry, app.current_user_id());
  RETURN v_id;
END
$$;

-- p_action: deposit {bank_account_id} | clear {date, bank_account_id} | bounce {date} | endorse {date, party_id} | cancel {date}
CREATE OR REPLACE FUNCTION app.acc_cheque_action(p_cheque uuid, p_action text, p_doc jsonb DEFAULT '{}'::jsonb) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.acc_tenant();
  c        acc_cheques%ROWTYPE;
  b        acc_accounts%ROWTYPE;
  s        acc_parties%ROWTYPE;
  v_date   date := coalesce(nullif(p_doc ->> 'date', '')::date, app.acc_local_date(now()));
  v_bank   uuid := nullif(p_doc ->> 'bank_account_id', '')::uuid;
  v_lines  jsonb;
  v_status text;
  v_event  text;
  v_entry  uuid;
  v_memo   text;
BEGIN
  PERFORM app.acc_require_role('manager');
  SELECT * INTO c FROM acc_cheques WHERE tenant_id = v_tenant AND id = p_cheque FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'الشيك غير موجود' USING ERRCODE = '23503';
  END IF;
  IF v_date < c.issue_date THEN
    RAISE EXCEPTION 'تاريخ الإجراء يسبق تاريخ تسجيل الشيك (%)', c.issue_date USING ERRCODE = 'W0024';
  END IF;
  IF p_action IN ('deposit', 'clear') THEN
    v_bank := coalesce(v_bank, c.bank_account_id);
    SELECT * INTO b FROM acc_accounts WHERE tenant_id = v_tenant AND id = v_bank;
    IF NOT FOUND OR b.cash_kind IS NULL OR NOT b.is_active OR b.currency IS NOT NULL THEN
      RAISE EXCEPTION 'اختر بنكاً أو صندوقاً نشطاً بالعملة الأساسية' USING ERRCODE = 'W0024';
    END IF;
  END IF;

  IF c.direction = 'in' AND p_action = 'deposit' AND c.status = 'portfolio' THEN
    UPDATE acc_cheques SET status = 'deposited', bank_account_id = v_bank, updated_at = clock_timestamp()
     WHERE tenant_id = v_tenant AND id = c.id;
    INSERT INTO acc_cheque_events (tenant_id, cheque_id, event, event_date, actor) VALUES (v_tenant, c.id, 'deposited', v_date, app.current_user_id());
    RETURN NULL;
  ELSIF c.direction = 'in' AND p_action = 'clear' AND c.status IN ('portfolio', 'deposited') THEN
    v_status := 'cleared'; v_event := 'cleared'; v_memo := 'تحصيل';
    v_lines := jsonb_build_array(
      jsonb_build_object('account_id', v_bank, 'debit', c.amount),
      jsonb_build_object('account_id', app.acc_system_account('cheques_receivable'), 'credit', c.amount));
  ELSIF c.direction = 'in' AND p_action = 'bounce' AND c.status IN ('portfolio', 'deposited') THEN
    v_status := 'bounced'; v_event := 'bounced'; v_memo := 'ارتجاع';
    v_lines := jsonb_build_array(
      jsonb_build_object('account_id', app.acc_system_account('receivable'), 'debit', c.amount, 'party_id', c.party_id),
      jsonb_build_object('account_id', app.acc_system_account('cheques_receivable'), 'credit', c.amount));
  ELSIF c.direction = 'in' AND p_action = 'endorse' AND c.status = 'portfolio' THEN
    SELECT * INTO s FROM acc_parties WHERE tenant_id = v_tenant AND id = nullif(p_doc ->> 'party_id', '')::uuid;
    IF NOT FOUND OR NOT s.is_active OR s.kind = 'customer' THEN
      RAISE EXCEPTION 'اختر المورد الذي يُظهَّر له الشيك' USING ERRCODE = 'W0024';
    END IF;
    v_status := 'endorsed'; v_event := 'endorsed'; v_memo := 'تظهير إلى ' || s.name;
    v_lines := jsonb_build_array(
      jsonb_build_object('account_id', app.acc_system_account('payable'), 'debit', c.amount, 'party_id', s.id),
      jsonb_build_object('account_id', app.acc_system_account('cheques_receivable'), 'credit', c.amount));
  ELSIF c.direction = 'out' AND p_action = 'clear' AND c.status = 'issued' THEN
    v_status := 'cleared'; v_event := 'cleared'; v_memo := 'صرف من البنك';
    v_lines := jsonb_build_array(
      jsonb_build_object('account_id', app.acc_system_account('cheques_payable'), 'debit', c.amount),
      jsonb_build_object('account_id', v_bank, 'credit', c.amount));
  ELSIF c.direction = 'out' AND p_action = 'cancel' AND c.status = 'issued' THEN
    v_status := 'cancelled'; v_event := 'cancelled'; v_memo := 'إلغاء/ارتجاع';
    v_lines := jsonb_build_array(
      jsonb_build_object('account_id', app.acc_system_account('cheques_payable'), 'debit', c.amount),
      jsonb_build_object('account_id', app.acc_system_account('payable'), 'credit', c.amount, 'party_id', c.party_id));
  ELSE
    RAISE EXCEPTION 'هذا الإجراء غير متاح لشيك حالته الحالية' USING ERRCODE = 'W0024';
  END IF;

  v_entry := app.acc_insert_entry(v_date, 'cheque', c.id, c.display_number,
    left(v_memo || ' — شيك ' || c.display_number || ' رقم ' || c.cheque_number, 500), NULL, NULL, v_lines, NULL, NULL, 'reject', false);
  UPDATE acc_cheques
     SET status = v_status, updated_at = clock_timestamp(),
         bank_account_id = CASE WHEN p_action = 'clear' THEN v_bank ELSE bank_account_id END,
         endorsed_to = CASE WHEN p_action = 'endorse' THEN s.id ELSE endorsed_to END
   WHERE tenant_id = v_tenant AND id = c.id;
  INSERT INTO acc_cheque_events (tenant_id, cheque_id, event, event_date, entry_id, actor)
  VALUES (v_tenant, c.id, v_event, v_date, v_entry, app.current_user_id());
  RETURN v_entry;
END
$$;

-- ═══════════════ 5) التقسيط ═══════════════
CREATE TABLE acc_installment_plans (
  tenant_id    uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  id           uuid NOT NULL DEFAULT gen_random_uuid(),
  invoice_id   uuid NOT NULL,
  party_id     uuid NOT NULL,
  -- المبلغ المقسّط = المتبقي على الفاتورة عند إنشاء الخطة؛ والمسدَّد منذها = هذا المبلغ − المتبقي الآن.
  total        numeric(20, 4) NOT NULL CHECK (total > 0),
  frequency    text NOT NULL CHECK (frequency IN ('month', 'week')),
  status       text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
  notes        text CHECK (notes IS NULL OR length(notes) <= 500),
  created_by   text,
  created_at   timestamptz NOT NULL DEFAULT clock_timestamp(),
  cancelled_at timestamptz,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, invoice_id) REFERENCES acc_invoices (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, party_id)   REFERENCES acc_parties (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT acc_installment_plans_cancel CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL))
);
CREATE UNIQUE INDEX acc_installment_plans_active_uk ON acc_installment_plans (tenant_id, invoice_id) WHERE status = 'active';
CREATE INDEX acc_installment_plans_party_idx ON acc_installment_plans (tenant_id, party_id);

CREATE TABLE acc_installments (
  tenant_id uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  plan_id   uuid NOT NULL,
  seq       integer NOT NULL CHECK (seq > 0),
  due_date  date NOT NULL,
  amount    numeric(20, 4) NOT NULL CHECK (amount > 0),
  PRIMARY KEY (tenant_id, plan_id, seq),
  FOREIGN KEY (tenant_id, plan_id) REFERENCES acc_installment_plans (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX acc_installments_due_idx ON acc_installments (tenant_id, due_date);

-- p_doc: {invoice_id, count, first_due, frequency: month|week, notes, amounts?: [..]} — الأقساط متساوية والأخير يأخذ الباقي،
-- أو مبالغ مخصصة مجموعها = المتبقي.
CREATE OR REPLACE FUNCTION app.acc_create_installment_plan(p_doc jsonb) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.acc_tenant();
  i        acc_invoices%ROWTYPE;
  v_open   numeric;
  v_count  int := nullif(p_doc ->> 'count', '')::int;
  v_first  date := nullif(p_doc ->> 'first_due', '')::date;
  v_freq   text := coalesce(nullif(p_doc ->> 'frequency', ''), 'month');
  v_dec    int;
  v_each   numeric;
  v_sum    numeric := 0;
  v_amt    numeric;
  v_id     uuid := gen_random_uuid();
  v_custom boolean := jsonb_typeof(p_doc -> 'amounts') = 'array' AND jsonb_array_length(p_doc -> 'amounts') > 0;
  k        int;
BEGIN
  PERFORM app.acc_require_role('manager');
  SELECT app.acc_currency_decimals(base_currency) INTO v_dec FROM acc_settings WHERE tenant_id = v_tenant FOR SHARE;
  SELECT * INTO i FROM acc_invoices WHERE tenant_id = v_tenant AND id = nullif(p_doc ->> 'invoice_id', '')::uuid FOR SHARE;
  IF NOT FOUND OR i.kind <> 'sale' OR i.payment_mode <> 'credit' THEN
    RAISE EXCEPTION 'التقسيط لفاتورة بيع آجلة فقط' USING ERRCODE = 'W0024';
  END IF;
  IF EXISTS (SELECT 1 FROM acc_installment_plans WHERE tenant_id = v_tenant AND invoice_id = i.id AND status = 'active') THEN
    RAISE EXCEPTION 'للفاتورة % خطة تقسيط قائمة؛ ألغها أولاً لإعادة الجدولة', i.display_number USING ERRCODE = 'W0024';
  END IF;
  v_open := app.acc_invoice_open_amount(i.id);
  IF v_open <= 0 THEN
    RAISE EXCEPTION 'الفاتورة % مسددة بالكامل', i.display_number USING ERRCODE = 'W0024';
  END IF;
  IF v_freq NOT IN ('month', 'week') THEN
    RAISE EXCEPTION 'دورية الأقساط: شهرية أو أسبوعية' USING ERRCODE = 'W0024';
  END IF;
  IF v_custom THEN
    v_count := jsonb_array_length(p_doc -> 'amounts');
  END IF;
  IF v_count IS NULL OR v_count NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'عدد الأقساط بين 1 و120' USING ERRCODE = 'W0024';
  END IF;
  IF v_first IS NULL OR v_first < i.invoice_date THEN
    RAISE EXCEPTION 'تاريخ القسط الأول مطلوب ولا يسبق تاريخ الفاتورة' USING ERRCODE = 'W0024';
  END IF;

  INSERT INTO acc_installment_plans (tenant_id, id, invoice_id, party_id, total, frequency, notes, created_by)
  VALUES (v_tenant, v_id, i.id, i.party_id, v_open, v_freq, nullif(btrim(p_doc ->> 'notes'), ''), app.current_user_id());

  v_each := trunc(v_open / v_count, v_dec);
  FOR k IN 1..v_count LOOP
    IF v_custom THEN
      v_amt := (p_doc -> 'amounts' ->> (k - 1))::numeric;
      IF v_amt IS NULL OR v_amt <= 0 OR v_amt <> round(v_amt, v_dec) THEN
        RAISE EXCEPTION 'القسط %: المبلغ غير صالح', k USING ERRCODE = 'W0024';
      END IF;
    ELSE
      v_amt := CASE WHEN k = v_count THEN v_open - v_sum ELSE v_each END;
    END IF;
    IF v_amt <= 0 THEN
      RAISE EXCEPTION 'المبلغ المتبقي لا يكفي لهذا العدد من الأقساط' USING ERRCODE = 'W0024';
    END IF;
    INSERT INTO acc_installments (tenant_id, plan_id, seq, due_date, amount)
    VALUES (v_tenant, v_id, k,
            CASE v_freq WHEN 'month' THEN (v_first + make_interval(months => k - 1))::date ELSE v_first + 7 * (k - 1) END,
            v_amt);
    v_sum := v_sum + v_amt;
  END LOOP;
  IF v_sum <> v_open THEN
    RAISE EXCEPTION 'مجموع الأقساط (%) يجب أن يساوي المتبقي على الفاتورة (%)', trim_scale(v_sum), trim_scale(v_open) USING ERRCODE = 'W0024';
  END IF;
  RETURN v_id;
END
$$;

CREATE OR REPLACE FUNCTION app.acc_cancel_installment_plan(p_plan uuid) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
BEGIN
  PERFORM app.acc_require_role('manager');
  UPDATE acc_installment_plans SET status = 'cancelled', cancelled_at = clock_timestamp()
   WHERE tenant_id = app.acc_tenant() AND id = p_plan AND status = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'لا توجد خطة تقسيط قائمة بهذا المعرّف' USING ERRCODE = 'W0024';
  END IF;
END
$$;

-- ═══════════════ 6) عروض الأسعار ═══════════════
CREATE TABLE acc_quotes (
  tenant_id      uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  id             uuid NOT NULL DEFAULT gen_random_uuid(),
  number         bigint NOT NULL,
  display_number text NOT NULL,
  quote_date     date NOT NULL,
  valid_until    date,
  party_id       uuid,
  -- لعميل غير مسجل (عرض سريع)
  customer_name  text CHECK (customer_name IS NULL OR length(customer_name) <= 160),
  customer_phone text CHECK (customer_phone IS NULL OR length(customer_phone) <= 40),
  location_id    uuid,
  discount       numeric(20, 4) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  notes          text CHECK (notes IS NULL OR length(notes) <= 1000),
  status         text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'accepted', 'cancelled')),
  invoice_id     uuid,
  -- مجاميع محسوبة عند الحفظ بقواعد الفاتورة نفسها
  gross_total    numeric(20, 4) NOT NULL DEFAULT 0,
  discount_total numeric(20, 4) NOT NULL DEFAULT 0,
  net_total      numeric(20, 4) NOT NULL DEFAULT 0,
  tax_total      numeric(20, 4) NOT NULL DEFAULT 0,
  total          numeric(20, 4) NOT NULL DEFAULT 0,
  created_by     text,
  created_at     timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at     timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, party_id)    REFERENCES acc_parties (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, location_id) REFERENCES stock_locations (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, invoice_id)  REFERENCES acc_invoices (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT acc_quotes_number_uk UNIQUE (tenant_id, number),
  CONSTRAINT acc_quotes_accepted CHECK ((status = 'accepted') = (invoice_id IS NOT NULL))
);
CREATE INDEX acc_quotes_date_idx ON acc_quotes (tenant_id, quote_date DESC, number DESC);

CREATE TABLE acc_quote_lines (
  tenant_id   uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  quote_id    uuid NOT NULL,
  line_no     integer NOT NULL CHECK (line_no > 0),
  variant_id  uuid NOT NULL,
  quantity    numeric(18, 4) NOT NULL CHECK (quantity > 0),
  unit_price  numeric(18, 4) NOT NULL CHECK (unit_price >= 0),
  discount    numeric(20, 4) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  tax_rule_id uuid,
  line_total  numeric(20, 4) NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, quote_id, line_no),
  FOREIGN KEY (tenant_id, quote_id)    REFERENCES acc_quotes (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, variant_id)  REFERENCES product_variants (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, tax_rule_id) REFERENCES acc_tax_rules (tenant_id, id) ON DELETE RESTRICT
);

-- p_doc: {id?, date, valid_until, party_id, customer_name, customer_phone, location_id, discount, notes,
--         lines: [{variant_id, quantity, unit_price, discount, tax_rule_id}]}
-- الحساب مطابق لفاتورة البيع (0020): إجمالي السطر، خصمه، نصيبه من خصم العرض بالتناسب، ثم الضريبة الشاملة أو المضافة.
CREATE OR REPLACE FUNCTION app.acc_save_quote(p_doc jsonb) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_tenant  uuid := app.acc_tenant();
  v_id      uuid := nullif(p_doc ->> 'id', '')::uuid;
  v_party   uuid := nullif(p_doc ->> 'party_id', '')::uuid;
  v_disc    numeric := coalesce(nullif(p_doc ->> 'discount', '')::numeric, 0);
  v_dec     int;
  q         acc_quotes%ROWTYPE;
  p         acc_parties%ROWTYPE;
  v_rule    acc_tax_rules%ROWTYPE;
  r         record;
  v_number  bigint;
  v_gross   numeric; v_ldisc numeric; v_after numeric; v_alloc numeric; v_tax numeric; v_net numeric;
  v_base    numeric := 0; v_count int := 0; v_n int := 0; v_alloc_sum numeric := 0;
  v_g_t     numeric := 0; v_d_t numeric := 0; v_n_t numeric := 0; v_t_t numeric := 0;
  v_rate    numeric; v_incl boolean;
BEGIN
  PERFORM app.acc_require_role('manager');
  SELECT app.acc_currency_decimals(base_currency) INTO v_dec FROM acc_settings WHERE tenant_id = v_tenant FOR SHARE;
  IF v_party IS NOT NULL THEN
    SELECT * INTO p FROM acc_parties WHERE tenant_id = v_tenant AND id = v_party;
    IF NOT FOUND OR NOT p.is_active OR p.kind = 'supplier' THEN
      RAISE EXCEPTION 'اختر عميلاً نشطاً' USING ERRCODE = 'W0024';
    END IF;
  ELSIF nullif(btrim(p_doc ->> 'customer_name'), '') IS NULL THEN
    RAISE EXCEPTION 'اختر عميلاً أو اكتب اسم العميل' USING ERRCODE = 'W0024';
  END IF;
  IF v_disc < 0 OR v_disc <> round(v_disc, v_dec) THEN
    RAISE EXCEPTION 'خصم العرض غير صالح' USING ERRCODE = 'W0024';
  END IF;
  IF jsonb_typeof(p_doc -> 'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(p_doc -> 'lines') = 0 THEN
    RAISE EXCEPTION 'أضف صنفاً واحداً على الأقل' USING ERRCODE = 'W0024';
  END IF;
  IF jsonb_array_length(p_doc -> 'lines') > 300 THEN
    RAISE EXCEPTION 'العرض يتجاوز 300 سطر' USING ERRCODE = 'W0024';
  END IF;

  IF v_id IS NULL THEN
    v_id := gen_random_uuid();
    v_number := app.next_counter('acc_quote');
    INSERT INTO acc_quotes (tenant_id, id, number, display_number, quote_date, created_by)
    VALUES (v_tenant, v_id, v_number, 'Q-' || v_number,
            coalesce(nullif(p_doc ->> 'date', '')::date, app.acc_local_date(now())), app.current_user_id());
  ELSE
    SELECT * INTO q FROM acc_quotes WHERE tenant_id = v_tenant AND id = v_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'عرض السعر غير موجود' USING ERRCODE = '23503';
    END IF;
    IF q.status NOT IN ('draft', 'sent') THEN
      RAISE EXCEPTION 'عرض السعر % % ولا يُعدَّل', q.display_number,
        CASE q.status WHEN 'accepted' THEN 'تحوّل إلى فاتورة' ELSE 'ملغى' END USING ERRCODE = 'W0024';
    END IF;
    DELETE FROM acc_quote_lines WHERE tenant_id = v_tenant AND quote_id = v_id;
  END IF;

  CREATE TEMP TABLE IF NOT EXISTS acc_quote_calc (
    line_no int, variant_id uuid, quantity numeric, unit_price numeric, discount numeric, tax_rule_id uuid,
    rate numeric, inclusive boolean, gross numeric
  ) ON COMMIT DROP;
  DELETE FROM acc_quote_calc;
  FOR r IN
    SELECT x.*, o.n FROM jsonb_array_elements(p_doc -> 'lines') WITH ORDINALITY AS o(elem, n),
           LATERAL jsonb_to_record(o.elem) AS x(variant_id uuid, quantity numeric, unit_price numeric, discount numeric, tax_rule_id uuid)
  LOOP
    IF r.quantity IS NULL OR r.quantity <= 0 THEN
      RAISE EXCEPTION 'السطر %: الكمية يجب أن تكون موجبة', r.n USING ERRCODE = 'W0024';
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
    v_rate := 0; v_incl := false;
    IF r.tax_rule_id IS NOT NULL THEN
      SELECT * INTO v_rule FROM acc_tax_rules WHERE tenant_id = v_tenant AND id = r.tax_rule_id;
      IF NOT FOUND OR NOT v_rule.is_active OR v_rule.scope <> 'sales' THEN
        RAISE EXCEPTION 'السطر %: قاعدة الضريبة غير صالحة للبيع', r.n USING ERRCODE = 'W0024';
      END IF;
      v_rate := v_rule.rate; v_incl := v_rule.price_includes_tax;
    END IF;
    INSERT INTO acc_quote_calc VALUES (r.n, r.variant_id, r.quantity, r.unit_price, v_ldisc, r.tax_rule_id, v_rate, v_incl, v_gross);
  END LOOP;

  SELECT coalesce(sum(gross - discount), 0), count(*) INTO v_base, v_count FROM acc_quote_calc;
  IF v_disc > v_base THEN
    RAISE EXCEPTION 'خصم العرض يتجاوز مجموعه' USING ERRCODE = 'W0024';
  END IF;
  FOR r IN SELECT * FROM acc_quote_calc ORDER BY line_no LOOP
    v_n := v_n + 1;
    IF v_disc = 0 THEN
      v_alloc := 0;
    ELSIF v_n = v_count THEN
      v_alloc := v_disc - v_alloc_sum;
    ELSE
      v_alloc := round(v_disc * (r.gross - r.discount) / nullif(v_base, 0), v_dec);
    END IF;
    v_alloc_sum := v_alloc_sum + v_alloc;
    v_after := r.gross - r.discount - v_alloc;
    IF r.inclusive THEN
      v_tax := round(v_after * r.rate / (100 + r.rate), v_dec);
      v_net := v_after - v_tax;
    ELSE
      v_net := v_after;
      v_tax := round(v_net * r.rate / 100, v_dec);
    END IF;
    INSERT INTO acc_quote_lines (tenant_id, quote_id, line_no, variant_id, quantity, unit_price, discount, tax_rule_id, line_total)
    VALUES (v_tenant, v_id, r.line_no, r.variant_id, r.quantity, r.unit_price, r.discount, r.tax_rule_id, v_net + v_tax);
    v_g_t := v_g_t + r.gross;
    v_d_t := v_d_t + r.discount + v_alloc;
    v_n_t := v_n_t + v_net;
    v_t_t := v_t_t + v_tax;
  END LOOP;
  DELETE FROM acc_quote_calc;

  UPDATE acc_quotes
     SET quote_date = coalesce(nullif(p_doc ->> 'date', '')::date, quote_date),
         valid_until = nullif(p_doc ->> 'valid_until', '')::date,
         party_id = v_party,
         customer_name = CASE WHEN v_party IS NULL THEN nullif(btrim(p_doc ->> 'customer_name'), '') END,
         customer_phone = nullif(btrim(p_doc ->> 'customer_phone'), ''),
         location_id = nullif(p_doc ->> 'location_id', '')::uuid,
         discount = v_disc,
         notes = nullif(btrim(p_doc ->> 'notes'), ''),
         gross_total = v_g_t, discount_total = v_d_t, net_total = v_n_t, tax_total = v_t_t, total = v_n_t + v_t_t,
         updated_at = clock_timestamp()
   WHERE tenant_id = v_tenant AND id = v_id;
  RETURN v_id;
END
$$;

CREATE OR REPLACE FUNCTION app.acc_set_quote_status(p_quote uuid, p_status text) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  q acc_quotes%ROWTYPE;
BEGIN
  PERFORM app.acc_require_role('manager');
  IF p_status NOT IN ('draft', 'sent', 'cancelled') THEN
    RAISE EXCEPTION 'حالة العرض: مسودة أو مُرسل أو ملغى' USING ERRCODE = 'W0024';
  END IF;
  SELECT * INTO q FROM acc_quotes WHERE tenant_id = app.acc_tenant() AND id = p_quote FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'عرض السعر غير موجود' USING ERRCODE = '23503';
  END IF;
  IF q.status IN ('accepted', 'cancelled') THEN
    RAISE EXCEPTION 'عرض السعر % مغلق', q.display_number USING ERRCODE = 'W0024';
  END IF;
  UPDATE acc_quotes SET status = p_status, updated_at = clock_timestamp() WHERE tenant_id = q.tenant_id AND id = q.id;
END
$$;

-- تحويل العرض إلى فاتورة بيع: p_doc {date, payment_mode, cash_account_id, location_id, party_id (لعرض بلا عميل مسجل)}
CREATE OR REPLACE FUNCTION app.acc_convert_quote(p_quote uuid, p_doc jsonb) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  q       acc_quotes%ROWTYPE;
  v_inv   uuid;
  v_lines jsonb;
BEGIN
  SELECT * INTO q FROM acc_quotes WHERE tenant_id = app.acc_tenant() AND id = p_quote FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'عرض السعر غير موجود' USING ERRCODE = '23503';
  END IF;
  IF q.status NOT IN ('draft', 'sent') THEN
    RAISE EXCEPTION 'عرض السعر % مغلق', q.display_number USING ERRCODE = 'W0024';
  END IF;
  SELECT jsonb_agg(jsonb_build_object('variant_id', variant_id, 'quantity', quantity, 'unit_price', unit_price,
                                      'discount', discount, 'tax_rule_id', tax_rule_id) ORDER BY line_no)
    INTO v_lines FROM acc_quote_lines WHERE tenant_id = q.tenant_id AND quote_id = q.id;
  v_inv := app.acc_post_invoice(jsonb_build_object(
    'kind', 'sale',
    'date', p_doc ->> 'date',
    'payment_mode', coalesce(p_doc ->> 'payment_mode', 'cash'),
    'party_id', coalesce(q.party_id::text, nullif(p_doc ->> 'party_id', '')),
    'cash_account_id', p_doc ->> 'cash_account_id',
    'location_id', coalesce(nullif(p_doc ->> 'location_id', ''), q.location_id::text),
    'discount', q.discount,
    'reference', q.display_number,
    'notes', q.notes,
    'idempotency_key', 'acc-quote:' || q.id,
    'lines', v_lines));
  UPDATE acc_quotes SET status = 'accepted', invoice_id = v_inv, updated_at = clock_timestamp() WHERE tenant_id = q.tenant_id AND id = q.id;
  RETURN v_inv;
END
$$;

-- ═══════════════ 7) الإقفال السنوي ═══════════════
-- يرحّل أرصدة الإيرادات والمصروفات للسنة المالية المنتهية إلى «الأرباح المحتجزة» بقيد إقفال بتاريخ آخر يومها،
-- ثم يقفل الفترات حتى ذلك اليوم (اختياري). التراجع بقيد عكسي بعد إعادة فتح الفترة.
CREATE OR REPLACE FUNCTION app.acc_close_fiscal_year(p_year_end date, p_lock boolean DEFAULT true) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.acc_tenant();
  s        acc_settings%ROWTYPE;
  v_start  date;
  v_lines  jsonb := '[]'::jsonb;
  v_net    numeric := 0;
  v_entry  uuid;
  v_ref    text;
  r        record;
BEGIN
  PERFORM app.acc_require_role('owner');
  SELECT * INTO s FROM acc_settings WHERE tenant_id = v_tenant FOR UPDATE;
  IF p_year_end IS NULL OR extract(month FROM p_year_end + 1) <> s.fiscal_year_start_month OR extract(day FROM p_year_end + 1) <> 1 THEN
    RAISE EXCEPTION 'تاريخ نهاية السنة المالية يجب أن يكون آخر يوم قبل شهر بدايتها (الشهر %)', s.fiscal_year_start_month
      USING ERRCODE = 'W0024';
  END IF;
  IF p_year_end >= app.acc_local_date(now()) THEN
    RAISE EXCEPTION 'السنة المالية لم تنتهِ بعد' USING ERRCODE = 'W0024';
  END IF;
  v_start := (p_year_end + 1 - interval '1 year')::date;
  v_ref := 'FY-' || to_char(p_year_end, 'YYYY-MM-DD');
  IF EXISTS (SELECT 1 FROM acc_journal_entries e WHERE e.tenant_id = v_tenant AND e.source_type = 'closing' AND e.reference = v_ref
              AND NOT EXISTS (SELECT 1 FROM acc_journal_entries x WHERE x.tenant_id = e.tenant_id AND x.reverses_entry_id = e.id)) THEN
    RAISE EXCEPTION 'السنة المالية المنتهية في % مقفلة سابقاً', p_year_end USING ERRCODE = 'W0024';
  END IF;

  FOR r IN
    SELECT l.account_id, sum(l.debit - l.credit) AS bal
      FROM acc_journal_lines l
      JOIN acc_journal_entries e ON e.tenant_id = l.tenant_id AND e.id = l.entry_id
      JOIN acc_accounts a ON a.tenant_id = l.tenant_id AND a.id = l.account_id
     WHERE l.tenant_id = v_tenant AND a.account_type IN ('income', 'expense')
       AND e.entry_date BETWEEN v_start AND p_year_end
     GROUP BY l.account_id, a.code
    HAVING sum(l.debit - l.credit) <> 0
     ORDER BY a.code
  LOOP
    v_lines := v_lines || jsonb_build_object('account_id', r.account_id, CASE WHEN r.bal > 0 THEN 'credit' ELSE 'debit' END, abs(r.bal));
    v_net := v_net + r.bal;
  END LOOP;
  IF jsonb_array_length(v_lines) = 0 THEN
    RAISE EXCEPTION 'لا أرصدة إيرادات أو مصروفات في السنة المنتهية في %', p_year_end USING ERRCODE = 'W0024';
  END IF;
  IF v_net <> 0 THEN
    -- صافي مدين = خسارة (تُخفّض الأرباح المحتجزة)، صافي دائن = ربح
    v_lines := v_lines || jsonb_build_object('account_id', app.acc_system_account('retained_earnings'),
                 CASE WHEN v_net > 0 THEN 'debit' ELSE 'credit' END, abs(v_net));
  END IF;
  v_entry := app.acc_insert_entry(p_year_end, 'closing', NULL, v_ref,
    'إقفال السنة المالية ' || v_start || ' — ' || p_year_end || ' في الأرباح المحتجزة', NULL, NULL, v_lines, NULL, NULL, 'reject', false);
  IF coalesce(p_lock, true) THEN
    PERFORM app.acc_close_period(date_trunc('month', p_year_end::timestamp)::date);
  END IF;
  RETURN v_entry;
END
$$;

-- التراجع عن الإقفال السنوي (المالك): يُعيد فتح الفترات من شهر نهاية السنة ويعكس قيد الإقفال.
CREATE OR REPLACE FUNCTION app.acc_reopen_fiscal_year(p_year_end date) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.acc_tenant();
  e        acc_journal_entries%ROWTYPE;
  v_lines  jsonb;
  v_month  date := date_trunc('month', p_year_end::timestamp)::date;
BEGIN
  PERFORM app.acc_require_role('owner');
  SELECT * INTO e FROM acc_journal_entries j
   WHERE j.tenant_id = v_tenant AND j.source_type = 'closing' AND j.reference = 'FY-' || to_char(p_year_end, 'YYYY-MM-DD')
     AND NOT EXISTS (SELECT 1 FROM acc_journal_entries x WHERE x.tenant_id = j.tenant_id AND x.reverses_entry_id = j.id);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'لا يوجد إقفال قائم للسنة المنتهية في %', p_year_end USING ERRCODE = 'W0024';
  END IF;
  IF EXISTS (SELECT 1 FROM acc_periods WHERE tenant_id = v_tenant AND starts_on = v_month AND status = 'closed') THEN
    PERFORM app.acc_reopen_period(v_month);
  END IF;
  SELECT jsonb_agg(jsonb_build_object('account_id', account_id, 'debit', credit, 'credit', debit) ORDER BY line_no)
    INTO v_lines FROM acc_journal_lines WHERE tenant_id = v_tenant AND entry_id = e.id;
  RETURN app.acc_insert_entry(e.entry_date, 'reversal', e.id, e.reference,
    'إلغاء إقفال السنة المالية المنتهية في ' || p_year_end, NULL, NULL, v_lines, NULL, e.id, 'reject', false);
END
$$;

-- ═══════════════ 8) حارس فاتورة الشراء على أمر الاستلام ═══════════════
CREATE OR REPLACE FUNCTION app.acc_guard_receiving_invoice() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_ro       uuid;
  v_kind     text;
  v_received numeric;
  v_invoiced numeric;
BEGIN
  SELECT receiving_order_id, kind INTO v_ro, v_kind FROM acc_invoices WHERE tenant_id = NEW.tenant_id AND id = NEW.invoice_id;
  IF v_ro IS NULL OR v_kind <> 'purchase' THEN
    RETURN NULL;
  END IF;
  SELECT coalesce(sum(quantity), 0) INTO v_received FROM stock_movements
   WHERE tenant_id = NEW.tenant_id AND document_type = 'receiving' AND document_id = v_ro
     AND variant_id = NEW.variant_id AND movement_type = 'receipt';
  SELECT coalesce(sum(l.quantity), 0) INTO v_invoiced
    FROM acc_invoice_lines l JOIN acc_invoices i ON i.tenant_id = l.tenant_id AND i.id = l.invoice_id
   WHERE l.tenant_id = NEW.tenant_id AND i.receiving_order_id = v_ro AND i.kind = 'purchase' AND l.variant_id = NEW.variant_id;
  IF v_invoiced > v_received THEN
    RAISE EXCEPTION 'الكمية المفوترة (%) تتجاوز المستلمة فعلاً في أمر الاستلام (%)', trim_scale(v_invoiced), trim_scale(v_received)
      USING ERRCODE = 'W0024';
  END IF;
  RETURN NULL;
END
$$;
CREATE CONSTRAINT TRIGGER acc_invoice_lines_receiving_guard AFTER INSERT ON acc_invoice_lines
  FOR EACH ROW EXECUTE FUNCTION app.acc_guard_receiving_invoice();

-- ═══════════════ 9) عزل المتاجر، الحراس، التدقيق، الصلاحيات ═══════════════
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['acc_revaluations', 'acc_cheques', 'acc_cheque_events', 'acc_installment_plans', 'acc_installments',
                           'acc_quotes', 'acc_quote_lines'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['acc_revaluations', 'acc_cheques', 'acc_installment_plans', 'acc_quotes'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION app.require_active_trial()',
                   'a00_trial_' || t, t);
  END LOOP;
  -- سجلات للإلحاق فقط
  FOREACH t IN ARRAY ARRAY['acc_revaluations', 'acc_cheque_events', 'acc_installments'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION app.acc_forbid_journal_mutation()', t || '_immutable', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION app.acc_forbid_journal_mutation()', t || '_no_truncate', t);
  END LOOP;
END
$$;

CREATE TRIGGER acc_cheques_audit AFTER INSERT OR UPDATE ON acc_cheques FOR EACH ROW EXECUTE FUNCTION app.audit_row();
CREATE TRIGGER acc_installment_plans_audit AFTER INSERT OR UPDATE ON acc_installment_plans FOR EACH ROW EXECUTE FUNCTION app.audit_row();
CREATE TRIGGER acc_quotes_audit AFTER INSERT OR UPDATE ON acc_quotes FOR EACH ROW EXECUTE FUNCTION app.audit_row();

REVOKE EXECUTE ON FUNCTION
  app.acc_require_doc_role(text), app.acc_ensure_pro_accounts(uuid), app.acc_freeze_account_currency(),
  app.acc_guard_currency_line(), app.acc_guard_receiving_invoice()
FROM PUBLIC;

GRANT SELECT ON acc_revaluations, acc_cheques, acc_cheque_events, acc_installment_plans, acc_installments,
                acc_quotes, acc_quote_lines TO warehouse_app;
GRANT EXECUTE ON FUNCTION
  app.acc_set_cashier_mode(boolean),
  app.acc_create_cash_account(text, text, text),
  app.acc_cash_balances(uuid, date),
  app.acc_post_cash_transfer(jsonb),
  app.acc_revalue_currency(text, numeric, date),
  app.acc_system_account(text),
  app.acc_register_cheque(jsonb),
  app.acc_cheque_action(uuid, text, jsonb),
  app.acc_create_installment_plan(jsonb),
  app.acc_cancel_installment_plan(uuid),
  app.acc_save_quote(jsonb),
  app.acc_set_quote_status(uuid, text),
  app.acc_convert_quote(uuid, jsonb),
  app.acc_close_fiscal_year(date, boolean),
  app.acc_reopen_fiscal_year(date)
TO warehouse_app;
