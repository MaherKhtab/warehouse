import type { Metadata } from "next";
import { galleryMeta } from "@/components/gallery/meta";
import type { GalleryTemplate } from "@/core/template-gallery";

export function pageMeta(t: GalleryTemplate | null): Metadata {
  const { title, description, cover } = galleryMeta(t);
  const images = [{ url: cover, width: 1200, height: 630, alt: title }];
  // openGraph يُورَّث كاملاً من الجذر لا خانة خانة: يُكتب كله هنا
  return { title, description, openGraph: { type: "website", locale: "ar_SA", siteName: "كايروس", title, description, images }, twitter: { card: "summary_large_image", title, description, images } };
}
