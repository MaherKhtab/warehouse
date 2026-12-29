// رابط الموقع العام: ما ضُبط صراحة (نطاق خاص)، وإلا الرابط الذي تعطيه Render للخدمة تلقائياً.
export const SITE_URL = process.env.BETTER_AUTH_URL || process.env.RENDER_EXTERNAL_URL || undefined;

/** نسخة قوالب المهن التي لا تنام (GitHub Pages، يبنيها npm run gallery). هي ما يُرسل للزبون: تُفتح فوراً وتظهر معاينتها في واتساب. */
export const GALLERY_URL = process.env.GALLERY_URL || "https://maherkhtab.github.io/almustawda/templates";
