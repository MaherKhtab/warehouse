// روابط غرفة التحكم. الزبون في الرابط بموقعه ورقمه الثابت: ‎/admin/c/warehouse-1‎ — يُقرأ ويُحفظ ويُرسل.
import { isEditionId, type EditionId } from "@/core/editions";

export function customerSlug(ref: string, no: number): string {
  return `${ref.split(":")[0]}-${no}`;
}

export function customerHref(ref: string, no: number): string {
  return `/admin/c/${customerSlug(ref, no)}`;
}

/** «warehouse-1» أو «1» (الموقع الجاري). */
export function parseSlug(slug: string, home: EditionId): { site: EditionId; no: number } | null {
  const m = /^(?:([a-z]+)-)?(\d{1,6})$/.exec(slug);
  if (!m) return null;
  const site = m[1] ?? home;
  return isEditionId(site) ? { site, no: Number(m[2]) } : null;
}
