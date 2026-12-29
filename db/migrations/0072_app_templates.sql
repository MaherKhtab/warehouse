-- 0072: قوالب المهن داخل تطبيق المحاسبة: مخفية عن الجميع حتى يفتحها مالك المنصة لنسخة بعينها من غرفة التحكم.
ALTER TABLE app_licenses ADD COLUMN IF NOT EXISTS templates boolean NOT NULL DEFAULT false;
