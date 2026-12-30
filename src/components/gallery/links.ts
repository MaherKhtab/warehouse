// رابط طلب التجربة من صفحة مهنة، ورسالته: المهنة تسافر معهما حتى يُنشأ الحساب جاهزاً عليها.
import { SECTIONS } from "@/components/shell/SectionSwitch";
import { EDITIONS, type EditionId } from "@/core/editions";
import { GALLERY, type GalleryTemplate } from "@/core/template-gallery";

/** داخل قسم المهنة نفسه. */
export const trialPath = (t: GalleryTemplate): string => `/signup?trade=${t.id}`;
/** عبر رابط دخول القسم (الأقسام الثلاثة على خدمة واحدة، أو من موقع آخر). */
export const trialEntry = (t: GalleryTemplate): string => `${SECTIONS.find((s) => s.id === t.sites[0])!.href}?to=${encodeURIComponent(trialPath(t))}`;

/** المهنة في الرابط، إن كانت مما يناسب هذا القسم. */
export function askedTrade(raw: unknown, section: EditionId): GalleryTemplate | null {
  return GALLERY.find((t) => t.id === raw && t.sites.includes(section)) ?? null;
}

export const trialMessage = (section: EditionId, t: GalleryTemplate | null): string =>
  `مرحباً، أريد تجربة ${EDITIONS[section].name} مجاناً ثلاثة أيام${t ? `، على قالب «${t.name}»` : ""}.`;
