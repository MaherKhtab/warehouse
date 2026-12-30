-- 0074: التجربة المجانية في المواقع سبعة أيام، كالتطبيقات (APP_TRIAL_DAYS).
-- للمتاجر الجديدة فقط: كل متجر موجود يبقى على موعده. ومدة غيّرها مالك المنصة بنفسه (ليست 3) لا تُمس.
UPDATE platform_settings SET value = '7', updated_at = now() WHERE key = 'trial_days' AND value = '3';
