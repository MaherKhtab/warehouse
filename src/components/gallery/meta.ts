// عنوان ووصف وصورة كل صفحة: لمعاينة الرابط في واتساب. مشتركة بين الموقع والنسخة التي لا تنام (scripts/gallery.mjs).
import { GALLERY, type GalleryTemplate } from "@/core/template-gallery";

export const galleryMeta = (t: GalleryTemplate | null) =>
  t
    ? { title: `نظام جاهز لـ«${t.name}»`, description: `${t.about} جرّب النموذج بنفسك قبل أن تشترك.`, cover: `/templates/covers/${t.id}.jpg` }
    : { title: "نظام جاهز لمهنتك", description: `${GALLERY.length} قوالب جاهزة: ألبسة، غذائيات، قطع سيارات، موبايلات، أدوات منزلية وغيرها. اختر مهنتك وجرّب نموذجك قبل أن تشترك.`, cover: "/templates/covers/all.jpg" };
