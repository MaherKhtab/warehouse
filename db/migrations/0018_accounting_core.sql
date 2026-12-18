-- 0018: نواة الدفتر المحاسبي «كايروس للمحاسبة» — المرحلة الأولى.
--   acc_settings         : إعدادات المحاسبة لكل متجر (العملة الأساسية SYP افتراضياً، المتوسط المرجّح، مستوى الواجهة).
--   acc_accounts         : شجرة حسابات هرمية؛ الترحيل على الحسابات الفرعية فقط.
--   acc_periods          : فترات شهرية؛ الإقفال تراكمي (إقفال شهر = إقفال كل ما قبله) فيكفي «تاريخ إقفال» واحد.
--   acc_journal_entries  : رؤوس القيود — للإلحاق فقط.
--   acc_journal_lines    : أسطر القيود — للإلحاق فقط؛ مجموع المدين = مجموع الدائن (يُفحص فوراً ثم مجدداً عند COMMIT).
--   acc_account_balances : رصيد كل حساب في كل شهر — يحدّثه مشغّل الأسطر فقط.
-- المحرك يعمل لكل متجر (الشجرة تُنشأ تلقائياً لكل متجر قائم وجديد)؛ إظهار الواجهة قرار منفصل (المرحلة 5).
-- دور التطبيق: SELECT فقط على كل جداول المحاسبة؛ كل كتابة عبر دوال تتحقق من الدور والقواعد.
--
-- رموز الأخطاء (رسائلها عربية من قاعدة البيانات لأنها تحمل تفاصيل: التاريخ، المجموع، رقم السطر):
--   W0022 الفترة مقفلة · W0023 قيد غير متوازن أو ناقص · W0024 مخالفة قاعدة محاسبية
--   W0025 محاولة تعديل/حذف قيد مرحَّل · W0026 محاولة تعديل رصيد حساب مباشرة

-- ═══════════════ أدوات عامة ═══════════════

-- خانات العملة (ISO 4217). مطابقة لـ src/core/accounting/currency.ts (اختبار يتحقق من التطابق).
CREATE OR REPLACE FUNCTION app.acc_currency_decimals(p_code text) RETURNS int
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_code IN ('BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND') THEN 3
    WHEN p_code IN ('JPY', 'KRW', 'VND', 'CLP', 'ISK', 'UGX', 'XAF', 'XOF', 'PYG', 'RWF') THEN 0
    ELSE 2
  END
$$;

-- المتجر الحالي أو خطأ واضح.
CREATE OR REPLACE FUNCTION app.acc_tenant() RETURNS uuid
LANGUAGE plpgsql STABLE
AS $$
DECLARE
  v uuid := app.current_tenant_id();
BEGIN
  IF v IS NULL THEN
    RAISE EXCEPTION 'tenant context is not set' USING ERRCODE = 'W0005';
  END IF;
  RETURN v;
END
$$;

-- الحد الأدنى للدور (owner ⊃ manager ⊃ staff) — مطابق لـ hasRole في src/core/roles.ts.
-- بلا مستخدم موثّق في السياق لا تُقبل أي عملية محاسبية يدوية.
CREATE OR REPLACE FUNCTION app.acc_require_role(p_min text) RETURNS text
LANGUAGE plpgsql STABLE
AS $$
DECLARE
  v_role text := app.current_member_role();
BEGIN
  IF v_role IS NULL
     OR (CASE v_role WHEN 'owner' THEN 3 WHEN 'manager' THEN 2 WHEN 'staff' THEN 1 ELSE 0 END)
        < (CASE p_min WHEN 'owner' THEN 3 WHEN 'manager' THEN 2 ELSE 1 END) THEN
    RAISE EXCEPTION 'role % is required for this accounting operation', p_min USING ERRCODE = 'W0010';
  END IF;
  RETURN v_role;
END
$$;

-- ═══════════════ 1) الإعدادات ═══════════════
CREATE TABLE acc_settings (
  tenant_id               uuid PRIMARY KEY REFERENCES tenants (id) ON DELETE CASCADE,
  base_currency           text NOT NULL DEFAULT 'SYP' CHECK (base_currency ~ '^[A-Z]{3}$'),
  costing_method          text NOT NULL DEFAULT 'avco' CHECK (costing_method IN ('avco')),
  fiscal_year_start_month smallint NOT NULL DEFAULT 1 CHECK (fiscal_year_start_month BETWEEN 1 AND 12),
  ui_level                text NOT NULL DEFAULT 'basic' CHECK (ui_level IN ('basic', 'standard', 'advanced')),
  -- لحظة تأكيد المالك للتفعيل (اختيار العملة)؛ المحرك يعمل قبلها وبعدها.
  activated_at            timestamptz,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER acc_settings_touch BEFORE UPDATE ON acc_settings
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

-- ═══════════════ 2) شجرة الحسابات ═══════════════
CREATE TABLE acc_accounts (
  tenant_id    uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id           uuid NOT NULL DEFAULT gen_random_uuid(),
  parent_id    uuid,
  -- ترميز هرمي رقمي: رمز الفرعي يبدأ برمز أبيه (1 ← 11 ← 111 ← 1111)
  code         text NOT NULL CHECK (code ~ '^[0-9]{1,16}$'),
  name         text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  account_type text NOT NULL CHECK (account_type IN ('asset', 'liability', 'equity', 'income', 'expense')),
  -- طبيعة الرصيد: مدين للأصول والمصروفات، دائن لغيرها؛ الحسابات المقابلة (كمردودات المبيعات) مدينة
  normal_side  text NOT NULL CHECK (normal_side IN ('debit', 'credit')),
  is_group     boolean NOT NULL DEFAULT false,
  -- حسابات النظام (المخزون، الذمم، المبيعات…): لا تُوقف ولا تتغير طبيعتها، ويعثر عليها المحرك بمفتاحها
  system_key   text CHECK (system_key IS NULL OR system_key ~ '^[a-z_]{2,40}$'),
  -- الحسابات الرقابية (المخزون، الذمم…) تُرحّلها المستندات فقط، لا القيود اليدوية
  allow_manual boolean NOT NULL DEFAULT true,
  cash_kind    text CHECK (cash_kind IS NULL OR cash_kind IN ('cash', 'bank')),
  is_active    boolean NOT NULL DEFAULT true,
  path         text NOT NULL DEFAULT '',
  depth        integer NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, parent_id) REFERENCES acc_accounts (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT acc_accounts_code_uk UNIQUE (tenant_id, code),
  CONSTRAINT acc_accounts_system_key_uk UNIQUE (tenant_id, system_key),
  CONSTRAINT acc_accounts_cash_leaf CHECK (cash_kind IS NULL OR (account_type = 'asset' AND NOT is_group))
);
CREATE INDEX acc_accounts_parent_idx ON acc_accounts (tenant_id, parent_id);
CREATE INDEX acc_accounts_path_idx   ON acc_accounts (tenant_id, path text_pattern_ops);
CREATE TRIGGER acc_accounts_touch BEFORE UPDATE ON acc_accounts
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

-- ═══════════════ 3) الفترات ═══════════════
CREATE TABLE acc_periods (
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  id         uuid NOT NULL DEFAULT gen_random_uuid(),
  starts_on  date NOT NULL,
  ends_on    date NOT NULL,
  status     text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  closed_at  timestamptz,
  closed_by  text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT acc_periods_month_uk UNIQUE (tenant_id, starts_on),
  CONSTRAINT acc_periods_is_month CHECK (
    starts_on = date_trunc('month', starts_on::timestamp)::date
    AND ends_on = (date_trunc('month', starts_on::timestamp) + interval '1 month - 1 day')::date),
  CONSTRAINT acc_periods_closed_fields CHECK ((status = 'closed') = (closed_at IS NOT NULL))
);

-- آخر يوم مقفل (NULL = لا إقفال). الإقفال تراكمي، فكل تاريخ <= هذا اليوم مقفل.
CREATE OR REPLACE FUNCTION app.acc_lock_date() RETURNS date
LANGUAGE sql STABLE
AS $$
  SELECT max(ends_on) FROM acc_periods WHERE tenant_id = app.current_tenant_id() AND status = 'closed'
$$;

-- ═══════════════ 4) القيود ═══════════════
CREATE TABLE acc_journal_entries (
  tenant_id         uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  id                uuid NOT NULL DEFAULT gen_random_uuid(),
  number            bigint NOT NULL,
  entry_date        date NOT NULL,
  period_start      date NOT NULL,
  -- التاريخ الأصلي لقيد نظامي نُقل إلى أول يوم مفتوح لأن فترته مقفلة («ترحيل متأخر»)
  original_date     date,
  source_type       text NOT NULL CHECK (source_type IN (
                      'manual', 'reversal', 'opening', 'stock_movement', 'invoice', 'voucher', 'closing')),
  source_id         uuid,
  reference         text CHECK (reference IS NULL OR length(reference) <= 100),
  memo              text CHECK (memo IS NULL OR length(memo) <= 500),
  -- NULL = العملة الأساسية للمتجر (فتبقى القيود صحيحة إن اختار المالك عملته عند التفعيل)
  currency          text CHECK (currency IS NULL OR currency ~ '^[A-Z]{3}$'),
  exchange_rate     numeric(20, 10) CHECK (exchange_rate IS NULL OR exchange_rate > 0),
  total             numeric(20, 4) NOT NULL CHECK (total > 0),
  reverses_entry_id uuid,
  idempotency_key   text CHECK (idempotency_key IS NULL OR length(idempotency_key) BETWEEN 1 AND 200),
  posted_by         text,
  posted_at         timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, reverses_entry_id) REFERENCES acc_journal_entries (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT acc_journal_entries_number_uk      UNIQUE (tenant_id, number),
  CONSTRAINT acc_journal_entries_idempotency_uk UNIQUE (tenant_id, idempotency_key),
  CONSTRAINT acc_journal_entries_single_reversal UNIQUE (tenant_id, reverses_entry_id),
  CONSTRAINT acc_journal_entries_reversal_link CHECK ((source_type = 'reversal') = (reverses_entry_id IS NOT NULL)),
  CONSTRAINT acc_journal_entries_period CHECK (period_start = date_trunc('month', entry_date::timestamp)::date),
  CONSTRAINT acc_journal_entries_currency_pair CHECK ((currency IS NULL) = (exchange_rate IS NULL)),
  CONSTRAINT acc_journal_entries_late CHECK (original_date IS NULL OR original_date < entry_date)
);
CREATE INDEX acc_journal_entries_date_idx   ON acc_journal_entries (tenant_id, entry_date DESC, number DESC);
CREATE INDEX acc_journal_entries_source_idx ON acc_journal_entries (tenant_id, source_type, source_id) WHERE source_id IS NOT NULL;

CREATE TABLE acc_journal_lines (
  tenant_id       uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  id              uuid NOT NULL DEFAULT gen_random_uuid(),
  entry_id        uuid NOT NULL,
  line_no         integer NOT NULL CHECK (line_no > 0),
  account_id      uuid NOT NULL,
  -- بالعملة الأساسية؛ أحد الطرفين فقط موجب
  debit           numeric(18, 4) NOT NULL DEFAULT 0 CHECK (debit >= 0),
  credit          numeric(18, 4) NOT NULL DEFAULT 0 CHECK (credit >= 0),
  -- بعملة القيد الأجنبية: موجب للمدين وسالب للدائن
  amount_currency numeric(18, 4),
  -- بُعد الفرع/المستودع (اختياري)
  location_id     uuid,
  memo            text CHECK (memo IS NULL OR length(memo) <= 300),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, entry_id)    REFERENCES acc_journal_entries (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, account_id)  REFERENCES acc_accounts (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, location_id) REFERENCES stock_locations (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT acc_journal_lines_no_uk UNIQUE (tenant_id, entry_id, line_no),
  CONSTRAINT acc_journal_lines_one_side CHECK ((debit > 0) <> (credit > 0)),
  CONSTRAINT acc_journal_lines_currency_sign CHECK (
    amount_currency IS NULL OR (amount_currency <> 0 AND (amount_currency > 0) = (debit > 0)))
);
CREATE INDEX acc_journal_lines_account_idx ON acc_journal_lines (tenant_id, account_id);

-- ── الدفتر للإلحاق فقط: التصحيح بقيد عكسي ──
CREATE OR REPLACE FUNCTION app.acc_forbid_journal_mutation() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'journal is append-only; post a reversing entry instead' USING ERRCODE = 'W0025';
END
$$;
CREATE TRIGGER acc_journal_entries_immutable BEFORE UPDATE OR DELETE ON acc_journal_entries
  FOR EACH ROW EXECUTE FUNCTION app.acc_forbid_journal_mutation();
CREATE TRIGGER acc_journal_entries_no_truncate BEFORE TRUNCATE ON acc_journal_entries
  FOR EACH STATEMENT EXECUTE FUNCTION app.acc_forbid_journal_mutation();
CREATE TRIGGER acc_journal_lines_immutable BEFORE UPDATE OR DELETE ON acc_journal_lines
  FOR EACH ROW EXECUTE FUNCTION app.acc_forbid_journal_mutation();
CREATE TRIGGER acc_journal_lines_no_truncate BEFORE TRUNCATE ON acc_journal_lines
  FOR EACH STATEMENT EXECUTE FUNCTION app.acc_forbid_journal_mutation();

-- ── خط الدفاع الثاني: كل قيد متوازن وله سطران على الأقل عند COMMIT، أياً كان مسار الإدراج ──
-- يعمل عند COMMIT: يضبط سياق متجر القيد نفسه (المعاملة قد تمر على عدة متاجر، كتهيئة الترحيل)، ويعيده كما كان.
CREATE OR REPLACE FUNCTION app.acc_check_entry_balanced() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_prev   text := current_setting('app.current_tenant_id', true);
  v_entry  uuid;
  v_n      int;
  v_debit  numeric;
  v_credit numeric;
  v_total  numeric;
  v_number bigint;
BEGIN
  IF TG_TABLE_NAME = 'acc_journal_entries' THEN
    v_entry := NEW.id;
  ELSE
    v_entry := NEW.entry_id;
  END IF;
  PERFORM set_config('app.current_tenant_id', NEW.tenant_id::text, true);
  SELECT count(*), coalesce(sum(debit), 0), coalesce(sum(credit), 0) INTO v_n, v_debit, v_credit
    FROM acc_journal_lines WHERE tenant_id = NEW.tenant_id AND entry_id = v_entry;
  SELECT total, number INTO v_total, v_number
    FROM acc_journal_entries WHERE tenant_id = NEW.tenant_id AND id = v_entry;
  IF v_n < 2 OR v_debit <> v_credit OR v_debit IS DISTINCT FROM v_total THEN
    RAISE EXCEPTION 'القيد رقم % غير متوازن: المدين % والدائن % (الأسطر %)', v_number, v_debit, v_credit, v_n
      USING ERRCODE = 'W0023';
  END IF;
  PERFORM set_config('app.current_tenant_id', coalesce(v_prev, ''), true);
  RETURN NULL;
END
$$;
CREATE CONSTRAINT TRIGGER acc_journal_entries_balanced AFTER INSERT ON acc_journal_entries
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.acc_check_entry_balanced();
CREATE CONSTRAINT TRIGGER acc_journal_lines_balanced AFTER INSERT ON acc_journal_lines
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.acc_check_entry_balanced();

-- ═══════════════ 5) الأرصدة (ناتج الدفتر، لا تُكتب يدوياً) ═══════════════
CREATE TABLE acc_account_balances (
  tenant_id    uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  account_id   uuid NOT NULL,
  period_start date NOT NULL,
  debit_total  numeric(20, 4) NOT NULL DEFAULT 0,
  credit_total numeric(20, 4) NOT NULL DEFAULT 0,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, account_id, period_start),
  FOREIGN KEY (tenant_id, account_id) REFERENCES acc_accounts (tenant_id, id) ON DELETE RESTRICT
);

CREATE OR REPLACE FUNCTION app.acc_apply_line() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_period date;
BEGIN
  SELECT period_start INTO v_period FROM acc_journal_entries WHERE tenant_id = NEW.tenant_id AND id = NEW.entry_id;
  PERFORM set_config('app.acc_apply', 'on', true);
  INSERT INTO acc_account_balances AS b (tenant_id, account_id, period_start, debit_total, credit_total)
  VALUES (NEW.tenant_id, NEW.account_id, v_period, NEW.debit, NEW.credit)
  ON CONFLICT (tenant_id, account_id, period_start) DO UPDATE
     SET debit_total  = b.debit_total + EXCLUDED.debit_total,
         credit_total = b.credit_total + EXCLUDED.credit_total,
         updated_at   = now();
  PERFORM set_config('app.acc_apply', 'off', true);
  RETURN NULL;
END
$$;
CREATE TRIGGER acc_journal_lines_apply AFTER INSERT ON acc_journal_lines
  FOR EACH ROW EXECUTE FUNCTION app.acc_apply_line();

-- لا تعديل مباشر للأرصدة حتى للمالك (كما في stock_items)
CREATE OR REPLACE FUNCTION app.acc_guard_balances() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF coalesce(current_setting('app.acc_apply', true), 'off') <> 'on' THEN
    RAISE EXCEPTION 'account balances change only through journal entries' USING ERRCODE = 'W0026';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER acc_account_balances_guard BEFORE INSERT OR UPDATE OR DELETE ON acc_account_balances
  FOR EACH ROW EXECUTE FUNCTION app.acc_guard_balances();
CREATE TRIGGER acc_account_balances_no_truncate BEFORE TRUNCATE ON acc_account_balances
  FOR EACH STATEMENT EXECUTE FUNCTION app.acc_guard_balances();

-- تدقيق: أي فرق بين الأرصدة ومجموع الأسطر (يجب أن يكون فارغاً دائماً)
CREATE VIEW acc_ledger_discrepancies WITH (security_invoker = true) AS
WITH ledger AS (
  SELECT l.tenant_id, l.account_id, e.period_start, sum(l.debit) AS debit, sum(l.credit) AS credit
    FROM acc_journal_lines l
    JOIN acc_journal_entries e ON e.tenant_id = l.tenant_id AND e.id = l.entry_id
   GROUP BY l.tenant_id, l.account_id, e.period_start
)
SELECT coalesce(b.tenant_id, g.tenant_id)       AS tenant_id,
       coalesce(b.account_id, g.account_id)     AS account_id,
       coalesce(b.period_start, g.period_start) AS period_start,
       coalesce(b.debit_total, 0)  AS balance_debit,
       coalesce(b.credit_total, 0) AS balance_credit,
       coalesce(g.debit, 0)        AS ledger_debit,
       coalesce(g.credit, 0)       AS ledger_credit
  FROM acc_account_balances b
  FULL JOIN ledger g ON g.tenant_id = b.tenant_id AND g.account_id = b.account_id AND g.period_start = b.period_start
 WHERE coalesce(b.debit_total, 0) <> coalesce(g.debit, 0) OR coalesce(b.credit_total, 0) <> coalesce(g.credit, 0);

-- ═══════════════ 6) قواعد الشجرة ═══════════════
CREATE OR REPLACE FUNCTION app.acc_account_rules() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_parent acc_accounts%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.parent_id IS DISTINCT FROM OLD.parent_id OR NEW.code IS DISTINCT FROM OLD.code
       OR NEW.account_type IS DISTINCT FROM OLD.account_type OR NEW.normal_side IS DISTINCT FROM OLD.normal_side
       OR NEW.system_key IS DISTINCT FROM OLD.system_key OR NEW.allow_manual IS DISTINCT FROM OLD.allow_manual
       OR NEW.path IS DISTINCT FROM OLD.path OR NEW.depth IS DISTINCT FROM OLD.depth THEN
      RAISE EXCEPTION 'رمز الحساب ومكانه في الشجرة ونوعه ثابتة بعد الإنشاء' USING ERRCODE = 'W0024';
    END IF;
    IF NEW.is_group IS DISTINCT FROM OLD.is_group THEN
      IF OLD.system_key IS NOT NULL THEN
        RAISE EXCEPTION 'لا تتغير طبيعة حساب نظامي («%»)', OLD.name USING ERRCODE = 'W0024';
      END IF;
      IF NEW.is_group AND EXISTS (SELECT 1 FROM acc_journal_lines WHERE tenant_id = NEW.tenant_id AND account_id = NEW.id) THEN
        RAISE EXCEPTION 'الحساب «%» عليه قيود؛ لا يتحول إلى حساب تجميعي', OLD.name USING ERRCODE = 'W0024';
      END IF;
      IF NOT NEW.is_group AND EXISTS (SELECT 1 FROM acc_accounts WHERE tenant_id = NEW.tenant_id AND parent_id = NEW.id) THEN
        RAISE EXCEPTION 'للحساب «%» حسابات فرعية؛ لا يتحول إلى حساب فرعي', OLD.name USING ERRCODE = 'W0024';
      END IF;
    END IF;
    IF OLD.is_active AND NOT NEW.is_active THEN
      IF OLD.system_key IS NOT NULL THEN
        RAISE EXCEPTION 'الحسابات النظامية لا تُوقف («%»)', OLD.name USING ERRCODE = 'W0024';
      END IF;
      IF EXISTS (SELECT 1 FROM acc_accounts WHERE tenant_id = NEW.tenant_id AND parent_id = NEW.id AND is_active) THEN
        RAISE EXCEPTION 'أوقف الحسابات الفرعية لـ«%» أولاً', OLD.name USING ERRCODE = 'W0024';
      END IF;
      IF EXISTS (SELECT 1 FROM acc_account_balances WHERE tenant_id = NEW.tenant_id AND account_id = NEW.id
                  GROUP BY account_id HAVING sum(debit_total) <> sum(credit_total)) THEN
        RAISE EXCEPTION 'رصيد الحساب «%» ليس صفراً؛ لا يُوقف', OLD.name USING ERRCODE = 'W0024';
      END IF;
    END IF;
    IF NOT OLD.is_active AND NEW.is_active AND NEW.parent_id IS NOT NULL
       AND EXISTS (SELECT 1 FROM acc_accounts WHERE tenant_id = NEW.tenant_id AND id = NEW.parent_id AND NOT is_active) THEN
      RAISE EXCEPTION 'فعّل الحساب الأب لـ«%» أولاً', OLD.name USING ERRCODE = 'W0024';
    END IF;
    RETURN NEW;
  END IF;

  -- الإدراج
  IF NEW.parent_id IS NULL THEN
    NEW.path := NEW.code;
    NEW.depth := 0;
    NEW.normal_side := coalesce(NEW.normal_side,
      CASE WHEN NEW.account_type IN ('asset', 'expense') THEN 'debit' ELSE 'credit' END);
    RETURN NEW;
  END IF;

  SELECT * INTO v_parent FROM acc_accounts WHERE tenant_id = NEW.tenant_id AND id = NEW.parent_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'parent account not found' USING ERRCODE = '23503';
  END IF;
  IF NOT v_parent.is_group THEN
    RAISE EXCEPTION '«%» ليس حساباً تجميعياً؛ لا تُضاف تحته حسابات', v_parent.name USING ERRCODE = 'W0024';
  END IF;
  IF NOT v_parent.is_active THEN
    RAISE EXCEPTION 'الحساب الأب «%» موقوف', v_parent.name USING ERRCODE = 'W0024';
  END IF;
  IF NEW.account_type IS NOT NULL AND NEW.account_type <> v_parent.account_type THEN
    RAISE EXCEPTION 'نوع الحساب يجب أن يطابق نوع أبيه' USING ERRCODE = 'W0024';
  END IF;
  IF length(NEW.code) <= length(v_parent.code) OR left(NEW.code, length(v_parent.code)) <> v_parent.code THEN
    RAISE EXCEPTION 'رمز الحساب يجب أن يبدأ برمز الحساب الأب (%) وأن يكون أطول منه', v_parent.code USING ERRCODE = 'W0024';
  END IF;
  NEW.account_type := v_parent.account_type;
  NEW.normal_side := coalesce(NEW.normal_side, v_parent.normal_side);
  NEW.path := v_parent.path || '/' || NEW.code;
  NEW.depth := v_parent.depth + 1;
  RETURN NEW;
END
$$;
CREATE TRIGGER acc_accounts_rules BEFORE INSERT OR UPDATE ON acc_accounts
  FOR EACH ROW EXECUTE FUNCTION app.acc_account_rules();

-- ═══════════════ 7) التهيئة: الإعدادات والشجرة الافتراضية لكل متجر ═══════════════
-- شجرة واحدة لكل القطاعات (المستودع العام، الألبسة، منزلي)؛ العميل يضيف تحتها ما يحتاجه.
CREATE OR REPLACE FUNCTION app.acc_bootstrap_tenant(p_tenant uuid) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_prev text := current_setting('app.current_tenant_id', true);
  r      record;
BEGIN
  PERFORM set_config('app.current_tenant_id', p_tenant::text, true);
  PERFORM set_config('app.acc_bootstrap', 'on', true);

  INSERT INTO acc_settings (tenant_id) VALUES (p_tenant) ON CONFLICT (tenant_id) DO NOTHING;

  IF NOT EXISTS (SELECT 1 FROM acc_accounts WHERE tenant_id = p_tenant) THEN
    FOR r IN
      SELECT * FROM (VALUES
        ( 1, NULL, '1',    'الأصول',                          'asset',     NULL,     true,  'assets',                  true,  NULL),
        ( 2, '1',  '11',   'الأصول المتداولة',                 'asset',     NULL,     true,  'current_assets',          true,  NULL),
        ( 3, '11', '111',  'الصندوق والنقدية',                 'asset',     NULL,     true,  'cash_boxes',              true,  NULL),
        ( 4, '111','1111', 'الصندوق الرئيسي',                  'asset',     NULL,     false, 'cash',                    true,  'cash'),
        ( 5, '11', '112',  'البنوك',                           'asset',     NULL,     true,  'banks',                   true,  NULL),
        ( 6, '11', '113',  'العملاء (ذمم مدينة)',              'asset',     NULL,     false, 'receivable',              false, NULL),
        ( 7, '11', '114',  'المخزون',                          'asset',     NULL,     false, 'inventory',               false, NULL),
        ( 8, '11', '115',  'بضاعة في الطريق',                  'asset',     NULL,     false, 'inventory_transit',       false, NULL),
        ( 9, '11', '116',  'ضريبة المدخلات (على المشتريات)',    'asset',     NULL,     false, 'tax_input',               true,  NULL),
        (10, '1',  '12',   'الأصول الثابتة',                   'asset',     NULL,     true,  'fixed_assets',            true,  NULL),
        (11, NULL, '2',    'الخصوم',                           'liability', NULL,     true,  'liabilities',             true,  NULL),
        (12, '2',  '21',   'الخصوم المتداولة',                 'liability', NULL,     true,  'current_liabilities',     true,  NULL),
        (13, '21', '211',  'الموردون (ذمم دائنة)',             'liability', NULL,     false, 'payable',                 false, NULL),
        (14, '21', '212',  'بضاعة مستلمة لم تُفوتر',            'liability', NULL,     false, 'grni',                    false, NULL),
        (15, '21', '213',  'ضريبة المخرجات (على المبيعات)',     'liability', NULL,     false, 'tax_output',              true,  NULL),
        (16, NULL, '3',    'حقوق الملكية',                     'equity',    NULL,     true,  'equity',                  true,  NULL),
        (17, '3',  '31',   'رأس المال',                        'equity',    NULL,     false, 'capital',                 true,  NULL),
        (18, '3',  '32',   'أرصدة افتتاحية',                   'equity',    NULL,     false, 'opening_balance',         true,  NULL),
        (19, '3',  '33',   'الأرباح المحتجزة',                 'equity',    NULL,     false, 'retained_earnings',       true,  NULL),
        (20, NULL, '4',    'الإيرادات',                        'income',    NULL,     true,  'income',                  true,  NULL),
        (21, '4',  '41',   'المبيعات',                         'income',    NULL,     false, 'sales',                   true,  NULL),
        (22, '4',  '42',   'مردودات المبيعات',                 'income',    'debit',  false, 'sales_returns',           true,  NULL),
        (23, '4',  '43',   'الخصم المسموح به',                 'income',    'debit',  false, 'sales_discount',          true,  NULL),
        (24, '4',  '44',   'الخصم المكتسب',                    'income',    NULL,     false, 'purchase_discount',       true,  NULL),
        (25, '4',  '45',   'أرباح فروقات الجرد',               'income',    NULL,     false, 'inventory_gain',          true,  NULL),
        (26, '4',  '49',   'إيرادات أخرى',                     'income',    NULL,     false, 'other_income',            true,  NULL),
        (27, NULL, '5',    'المصروفات',                        'expense',   NULL,     true,  'expenses',                true,  NULL),
        (28, '5',  '51',   'تكلفة البضاعة المباعة',            'expense',   NULL,     false, 'cogs',                    true,  NULL),
        (29, '5',  '52',   'عجز الجرد',                        'expense',   NULL,     false, 'inventory_loss',          true,  NULL),
        (30, '5',  '53',   'خسائر الإتلاف',                    'expense',   NULL,     false, 'scrap_loss',              true,  NULL),
        (31, '5',  '54',   'فروقات أسعار الشراء',              'expense',   NULL,     false, 'purchase_price_variance', true,  NULL),
        (32, '5',  '55',   'فروقات صرف العملات',               'expense',   NULL,     false, 'fx_difference',           true,  NULL),
        (33, '5',  '59',   'مصاريف عامة',                      'expense',   NULL,     false, 'general_expense',         true,  NULL)
      ) AS c(ord, parent_code, code, name, account_type, normal_side, is_group, system_key, allow_manual, cash_kind)
      ORDER BY ord
    LOOP
      INSERT INTO acc_accounts (tenant_id, parent_id, code, name, account_type, normal_side, is_group, system_key, allow_manual, cash_kind)
      VALUES (p_tenant,
              (SELECT id FROM acc_accounts WHERE tenant_id = p_tenant AND code = r.parent_code),
              r.code, r.name, r.account_type, r.normal_side, r.is_group, r.system_key, r.allow_manual, r.cash_kind);
    END LOOP;
  END IF;

  PERFORM set_config('app.acc_bootstrap', 'off', true);
  PERFORM set_config('app.current_tenant_id', coalesce(v_prev, ''), true);
END
$$;

-- كل متجر جديد (بأي مسار) يحصل على دفاتره فوراً — دون تعديل app.create_tenant.
CREATE OR REPLACE FUNCTION app.acc_on_tenant_created() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
BEGIN
  PERFORM app.acc_bootstrap_tenant(NEW.id);
  RETURN NULL;
END
$$;
CREATE TRIGGER tenants_acc_bootstrap AFTER INSERT ON tenants
  FOR EACH ROW EXECUTE FUNCTION app.acc_on_tenant_created();

-- ═══════════════ 8) محرك الترحيل (داخلي — لا يُستدعى من دور التطبيق مباشرة) ═══════════════
-- p_lines: مصفوفة JSON من {account_id, debit, credit, amount_currency, location_id, memo}.
-- p_closed_policy: 'reject' للمستخدم (W0022)، و'shift' للنظام: يُنقل القيد لأول يوم مفتوح ويُحفظ تاريخه الأصلي،
--   فلا تُرفض عملية مخزنية أبداً بسبب إقفال محاسبي.
-- p_manual: يمنع الحسابات الرقابية والموقوفة (القيود اليدوية).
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
  r          record;
  a          acc_accounts%ROWTYPE;
BEGIN
  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_id FROM acc_journal_entries WHERE tenant_id = v_tenant AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN v_id;
    END IF;
  END IF;

  -- قفل مشترك على الإعدادات: يتسلسل مع إقفال الفترات وتغيير العملة (FOR UPDATE)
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
    SELECT x.account_id, x.debit, x.credit, x.amount_currency, o.n
      FROM jsonb_array_elements(p_lines) WITH ORDINALITY AS o(elem, n),
           LATERAL jsonb_to_record(o.elem) AS x(account_id uuid, debit numeric, credit numeric, amount_currency numeric)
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
      -- سطر تسوية التقريب وحده يُعفى من المبلغ الأجنبي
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

  INSERT INTO acc_journal_lines (tenant_id, entry_id, line_no, account_id, debit, credit, amount_currency, location_id, memo)
  SELECT v_tenant, v_id, o.n, x.account_id, coalesce(x.debit, 0), coalesce(x.credit, 0),
         CASE WHEN v_currency IS NULL THEN NULL ELSE x.amount_currency END,
         x.location_id, nullif(btrim(x.memo), '')
    FROM jsonb_array_elements(p_lines) WITH ORDINALITY AS o(elem, n),
         LATERAL jsonb_to_record(o.elem) AS x(account_id uuid, debit numeric, credit numeric, amount_currency numeric,
                                              location_id uuid, memo text);
  RETURN v_id;
END
$$;

-- ═══════════════ 9) واجهة المستخدم (دوال تتحقق من الدور) ═══════════════

-- قيد يدوي (مدير فأعلى). البيان إلزامي، والفترة يجب أن تكون مفتوحة.
CREATE OR REPLACE FUNCTION app.acc_post_manual_entry(
  p_entry_date      date,
  p_memo            text,
  p_reference       text,
  p_currency        text,
  p_exchange_rate   numeric,
  p_lines           jsonb,
  p_idempotency_key text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
BEGIN
  PERFORM app.acc_require_role('manager');
  IF p_memo IS NULL OR length(btrim(p_memo)) = 0 THEN
    RAISE EXCEPTION 'اكتب بيان القيد' USING ERRCODE = 'W0024';
  END IF;
  RETURN app.acc_insert_entry(p_entry_date, 'manual', NULL, p_reference, p_memo, p_currency, p_exchange_rate,
                              p_lines, p_idempotency_key, NULL, 'reject', true);
END
$$;

-- قيد عكسي مطابق لقيد يدوي (مدير فأعلى)، مرة واحدة. القيود التلقائية تُصحَّح من مستندها.
CREATE OR REPLACE FUNCTION app.acc_reverse_entry(p_entry_id uuid, p_entry_date date DEFAULT NULL, p_reason text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.acc_tenant();
  e        acc_journal_entries%ROWTYPE;
  v_lines  jsonb;
BEGIN
  PERFORM app.acc_require_role('manager');
  SELECT * INTO e FROM acc_journal_entries WHERE tenant_id = v_tenant AND id = p_entry_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'journal entry not found' USING ERRCODE = '23503';
  END IF;
  IF e.source_type = 'reversal' THEN
    RAISE EXCEPTION 'هذا قيد عكسي؛ لا يُعكس' USING ERRCODE = 'W0024';
  END IF;
  IF e.source_type <> 'manual' THEN
    RAISE EXCEPTION 'القيود التلقائية تُصحَّح من مستندها (عكس الحركة أو إلغاء المستند)، لا بعكس القيد مباشرة'
      USING ERRCODE = 'W0024';
  END IF;
  IF EXISTS (SELECT 1 FROM acc_journal_entries WHERE tenant_id = v_tenant AND reverses_entry_id = e.id) THEN
    RAISE EXCEPTION 'القيد رقم % معكوس سابقاً', e.number USING ERRCODE = 'W0024';
  END IF;
  IF p_entry_date IS NOT NULL AND p_entry_date < e.entry_date THEN
    RAISE EXCEPTION 'تاريخ القيد العكسي لا يسبق تاريخ القيد الأصلي (%)', e.entry_date USING ERRCODE = 'W0024';
  END IF;

  SELECT jsonb_agg(jsonb_build_object(
           'account_id', account_id, 'debit', credit, 'credit', debit,
           'amount_currency', -amount_currency, 'location_id', location_id, 'memo', memo) ORDER BY line_no)
    INTO v_lines
    FROM acc_journal_lines WHERE tenant_id = v_tenant AND entry_id = e.id;

  RETURN app.acc_insert_entry(
    coalesce(p_entry_date, greatest(current_date, e.entry_date)), 'reversal', e.id, e.reference,
    left('عكس القيد رقم ' || e.number || coalesce(' — ' || nullif(btrim(p_reason), ''), ''), 500),
    e.currency, e.exchange_rate, v_lines, NULL, e.id, 'reject', false);
END
$$;

-- إقفال تراكمي حتى نهاية شهر منتهٍ (المالك فقط). يُنشئ أسطر الأشهر الفارغة ليبقى السجل متصلاً.
CREATE OR REPLACE FUNCTION app.acc_close_period(p_month date) RETURNS date
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.acc_tenant();
  v_start  date;
  v_first  date;
BEGIN
  PERFORM app.acc_require_role('owner');
  IF p_month IS NULL THEN
    RAISE EXCEPTION 'اختر الشهر المراد إقفاله' USING ERRCODE = 'W0024';
  END IF;
  v_start := date_trunc('month', p_month::timestamp)::date;
  IF (v_start + interval '1 month - 1 day')::date >= current_date THEN
    RAISE EXCEPTION 'لا يُقفل شهر لم ينتهِ بعد' USING ERRCODE = 'W0024';
  END IF;
  PERFORM 1 FROM acc_settings WHERE tenant_id = v_tenant FOR UPDATE;

  SELECT least(min(starts_on), v_start) INTO v_first FROM acc_periods WHERE tenant_id = v_tenant;
  INSERT INTO acc_periods (tenant_id, starts_on, ends_on)
  SELECT v_tenant, m::date, (m + interval '1 month - 1 day')::date
    FROM generate_series(coalesce(v_first, v_start)::timestamp, v_start::timestamp, interval '1 month') AS m
  ON CONFLICT (tenant_id, starts_on) DO NOTHING;

  UPDATE acc_periods SET status = 'closed', closed_at = now(), closed_by = app.current_user_id()
   WHERE tenant_id = v_tenant AND starts_on <= v_start AND status = 'open';
  RETURN app.acc_lock_date();
END
$$;

-- إعادة فتح شهر مقفل (المالك فقط) — تُفتح معه كل الأشهر التالية ليبقى الإقفال تراكمياً. تُسجَّل في التدقيق.
CREATE OR REPLACE FUNCTION app.acc_reopen_period(p_month date) RETURNS date
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.acc_tenant();
  v_start  date;
BEGIN
  PERFORM app.acc_require_role('owner');
  IF p_month IS NULL THEN
    RAISE EXCEPTION 'اختر الشهر المراد فتحه' USING ERRCODE = 'W0024';
  END IF;
  v_start := date_trunc('month', p_month::timestamp)::date;
  PERFORM 1 FROM acc_settings WHERE tenant_id = v_tenant FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM acc_periods WHERE tenant_id = v_tenant AND starts_on = v_start AND status = 'closed') THEN
    RAISE EXCEPTION 'هذا الشهر ليس مقفلاً' USING ERRCODE = 'W0024';
  END IF;
  UPDATE acc_periods SET status = 'open', closed_at = NULL, closed_by = NULL
   WHERE tenant_id = v_tenant AND starts_on >= v_start AND status = 'closed';
  RETURN app.acc_lock_date();
END
$$;

-- الإعدادات (المالك فقط). العملة الأساسية تتغير ما دامت القيود كلها نظامية بالعملة الأساسية
-- (أرقام الكتالوج نفسها بعملة المتجر)، وتُقفل بعد أول مستند أو قيد يدوي أو قيد بعملة أجنبية.
CREATE OR REPLACE FUNCTION app.acc_update_settings(
  p_base_currency           text DEFAULT NULL,
  p_ui_level                text DEFAULT NULL,
  p_fiscal_year_start_month int DEFAULT NULL,
  p_activate                boolean DEFAULT false
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.acc_tenant();
  s        acc_settings%ROWTYPE;
  v_cur    text := nullif(upper(btrim(coalesce(p_base_currency, ''))), '');
  v_dec    int;
BEGIN
  PERFORM app.acc_require_role('owner');
  SELECT * INTO s FROM acc_settings WHERE tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'إعدادات المحاسبة غير مهيأة لهذا المتجر' USING ERRCODE = 'W0024';
  END IF;
  IF p_ui_level IS NOT NULL AND p_ui_level NOT IN ('basic', 'standard', 'advanced') THEN
    RAISE EXCEPTION 'مستوى الواجهة غير معروف' USING ERRCODE = 'W0024';
  END IF;
  IF p_fiscal_year_start_month IS NOT NULL AND p_fiscal_year_start_month NOT BETWEEN 1 AND 12 THEN
    RAISE EXCEPTION 'شهر بداية السنة المالية بين 1 و12' USING ERRCODE = 'W0024';
  END IF;

  IF v_cur IS NOT NULL AND v_cur <> s.base_currency THEN
    IF v_cur !~ '^[A-Z]{3}$' THEN
      RAISE EXCEPTION 'رمز العملة «%» غير صالح', v_cur USING ERRCODE = 'W0024';
    END IF;
    IF EXISTS (SELECT 1 FROM acc_journal_entries WHERE tenant_id = v_tenant
                AND (source_type NOT IN ('opening', 'stock_movement') OR currency IS NOT NULL)) THEN
      RAISE EXCEPTION 'لا تتغير العملة الأساسية بعد تسجيل مستندات أو قيود يدوية' USING ERRCODE = 'W0024';
    END IF;
    v_dec := app.acc_currency_decimals(v_cur);
    IF EXISTS (SELECT 1 FROM acc_journal_lines WHERE tenant_id = v_tenant
                AND debit + credit <> round(debit + credit, v_dec)) THEN
      RAISE EXCEPTION 'في الدفاتر مبالغ بكسور لا تقبلها عملة %', v_cur USING ERRCODE = 'W0024';
    END IF;
  END IF;

  UPDATE acc_settings
     SET base_currency           = coalesce(v_cur, base_currency),
         ui_level                = coalesce(p_ui_level, ui_level),
         fiscal_year_start_month = coalesce(p_fiscal_year_start_month::smallint, fiscal_year_start_month),
         activated_at            = CASE WHEN p_activate THEN coalesce(activated_at, now()) ELSE activated_at END
   WHERE tenant_id = v_tenant;
END
$$;

-- حساب جديد تحت حساب تجميعي (المالك فقط). النوع والطبيعة يُورثان من الأب.
CREATE OR REPLACE FUNCTION app.acc_create_account(
  p_parent_id uuid,
  p_code      text,
  p_name      text,
  p_is_group  boolean DEFAULT false,
  p_cash_kind text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.acc_tenant();
  v_id     uuid;
BEGIN
  PERFORM app.acc_require_role('owner');
  IF p_parent_id IS NULL THEN
    RAISE EXCEPTION 'اختر الحساب الأب؛ الحسابات الرئيسية الخمسة ثابتة' USING ERRCODE = 'W0024';
  END IF;
  INSERT INTO acc_accounts (tenant_id, parent_id, code, name, is_group, cash_kind)
  VALUES (v_tenant, p_parent_id, btrim(p_code), btrim(p_name), coalesce(p_is_group, false), p_cash_kind)
  RETURNING id INTO v_id;
  RETURN v_id;
END
$$;

-- تعديل الاسم أو الإيقاف أو الطبيعة (المالك فقط)؛ القواعد في مشغّل acc_accounts_rules. NULL = بلا تغيير.
CREATE OR REPLACE FUNCTION app.acc_update_account(
  p_id        uuid,
  p_name      text DEFAULT NULL,
  p_is_active boolean DEFAULT NULL,
  p_is_group  boolean DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.acc_tenant();
BEGIN
  PERFORM app.acc_require_role('owner');
  UPDATE acc_accounts
     SET name      = coalesce(nullif(btrim(p_name), ''), name),
         is_active = coalesce(p_is_active, is_active),
         is_group  = coalesce(p_is_group, is_group)
   WHERE tenant_id = v_tenant AND id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'account not found' USING ERRCODE = '23503';
  END IF;
END
$$;

-- ═══════════════ 10) عزل المتاجر ═══════════════
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'acc_settings', 'acc_accounts', 'acc_periods', 'acc_journal_entries', 'acc_journal_lines', 'acc_account_balances'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())', t);
  END LOOP;
END
$$;

-- ═══════════════ 11) تهيئة المتاجر القائمة ═══════════════
-- قبل حراس التجربة: متجر انتهت تجربته يحصل على دفاتره أيضاً (والمحرك يعمل له حين يُجدَّد).
DO $$
DECLARE
  t uuid;
BEGIN
  FOR t IN SELECT id FROM tenants LOOP
    PERFORM app.acc_bootstrap_tenant(t);
  END LOOP;
END
$$;

-- ═══════════════ 12) حارس القراءة فقط، والتدقيق ═══════════════
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['acc_settings', 'acc_accounts', 'acc_periods', 'acc_journal_entries'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION app.require_active_trial()',
                   'a00_trial_' || t, t);
  END LOOP;
END
$$;

-- تدقيق ما يفعله المستخدم فقط: لا التهيئة الآلية، ولا إنشاء الفترات تلقائياً، فلا يظهر أثر لوحدة مخفية.
-- القيود نفسها سجل تدقيق كامل (الرقم، من رحّل، ومتى) فلا تُكرَّر في audit_events.
CREATE TRIGGER acc_settings_audit AFTER UPDATE ON acc_settings
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
CREATE TRIGGER acc_accounts_audit AFTER INSERT OR UPDATE ON acc_accounts
  FOR EACH ROW WHEN (coalesce(current_setting('app.acc_bootstrap', true), 'off') <> 'on')
  EXECUTE FUNCTION app.audit_row();
CREATE TRIGGER acc_periods_audit AFTER UPDATE ON acc_periods
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();

-- ═══════════════ 13) الصلاحيات ═══════════════
REVOKE EXECUTE ON FUNCTION
  app.acc_tenant(), app.acc_require_role(text), app.acc_bootstrap_tenant(uuid), app.acc_on_tenant_created(),
  app.acc_apply_line(), app.acc_guard_balances(), app.acc_account_rules(), app.acc_check_entry_balanced(),
  app.acc_forbid_journal_mutation(),
  app.acc_insert_entry(date, text, uuid, text, text, text, numeric, jsonb, text, uuid, text, boolean)
FROM PUBLIC;

GRANT SELECT ON acc_settings, acc_accounts, acc_periods, acc_journal_entries, acc_journal_lines,
                acc_account_balances, acc_ledger_discrepancies TO warehouse_app;
GRANT EXECUTE ON FUNCTION
  app.acc_currency_decimals(text),
  app.acc_lock_date(),
  app.acc_post_manual_entry(date, text, text, text, numeric, jsonb, text),
  app.acc_reverse_entry(uuid, date, text),
  app.acc_close_period(date),
  app.acc_reopen_period(date),
  app.acc_update_settings(text, text, int, boolean),
  app.acc_create_account(uuid, text, text, boolean, text),
  app.acc_update_account(uuid, text, boolean, boolean)
TO warehouse_app;
