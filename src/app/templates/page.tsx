// صفحة عامة: كل المهن. لكل مهنة صفحتها ورابطها (/templates/auto-parts). ونسختها التي لا تنام: scripts/gallery.mjs
import type { Metadata } from "next";
import { GalleryHome } from "@/components/gallery/GalleryHome";
import { pageMeta } from "./meta";

export const metadata: Metadata = pageMeta(null);

export default function TemplatesPage() {
  return <GalleryHome at="/templates/*" api="/api/gallery" />;
}
