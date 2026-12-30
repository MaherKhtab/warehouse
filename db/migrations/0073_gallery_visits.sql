-- 0073: عدّاد صفحات قوالب المهن: كم جهازاً فتح كل مهنة في اليوم، وكم ضغط زر طلبها.
-- أرقام مجمّعة فقط: لا عنوان ولا جهاز ولا أي شيء عن الزائر. لمالك المنصة وحده (RLS + FORCE، بلا صلاحية لدور التطبيق).
CREATE TABLE gallery_visits (
  day   date    NOT NULL,
  -- معرّف المهنة، أو all لصفحة كل المهن
  trade text    NOT NULL CHECK (trade ~ '^[a-z]+(-[a-z]+)*$' AND length(trade) <= 40),
  -- view: فتح الصفحة، ask: ضغط «أريد هذا القالب» أو «اطلب تجربتك»
  kind  text    NOT NULL CHECK (kind IN ('view', 'ask')),
  n     integer NOT NULL CHECK (n > 0),
  PRIMARY KEY (day, trade, kind)
);
ALTER TABLE gallery_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE gallery_visits FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
  EXECUTE format('CREATE POLICY gallery_visits_admin ON gallery_visits FOR ALL USING (current_user = %L) WITH CHECK (current_user = %L)', current_user, current_user);
END
$$;
REVOKE ALL ON gallery_visits FROM PUBLIC;
