// رابط الموقع العام: ما ضُبط صراحة (نطاق خاص)، وإلا الرابط الذي تعطيه Render للخدمة تلقائياً.
export const SITE_URL = process.env.BETTER_AUTH_URL || process.env.RENDER_EXTERNAL_URL || undefined;
