-- 0075: «مركز الهادي»: تطبيق أندرويد لزبون واحد، باشتراك شهري يُدار من «التطبيقات» في غرفة التحكم.
--   سطر واحد لا أكثر: لا تجربة ولا نسخة ثانية. تغيير الهاتف = كلمة مرور جديدة على السطر نفسه.
ALTER TABLE app_licenses DROP CONSTRAINT app_licenses_app_check;
ALTER TABLE app_licenses ADD CONSTRAINT app_licenses_app_check CHECK (app IN ('warehouse', 'accounting', 'alhadi'));
CREATE UNIQUE INDEX app_licenses_alhadi_one ON app_licenses (app) WHERE app = 'alhadi';
