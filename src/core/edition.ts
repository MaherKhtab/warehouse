// الإصدار التجاري الجاري تشغيله. النواة تخدم كل القطاعات، لكن كل إصدار يُباع منفصلاً كموقع مستقل:
// يُختار بالمتغير NEXT_PUBLIC_APP_EDITION عند البناء (انظر editions.ts وDEPLOY.md) — بلا تغيير في النواة.
import { editionDefaultOn, editionHasFeature, isEditionId, resolveEdition, type EditionId } from "./editions";
import type { FeatureId } from "./features";
import type { SectorId } from "./presets/types";

export type { EditionDef, EditionId, EditionTerms } from "./editions";

// الوصول بالاسم الكامل ضروري: Next يستبدل process.env.NEXT_PUBLIC_* حرفياً في حزمة المتصفح.
export const EDITION = resolveEdition(process.env.NEXT_PUBLIC_APP_EDITION);

/** الأقسام الثلاثة على خدمة وقاعدة بيانات واحدة (scripts/sections.mjs)؛ في المواقع المنفصلة = false. */
export const COMBINED = process.env.NEXT_PUBLIC_COMBINED === "1";

/** نسخة سطح المكتب: الخادم وقاعدة البيانات على جهاز الزبون نفسه، وتعمل بلا إنترنت (desktop/). */
export const DESKTOP = process.env.NEXT_PUBLIC_DESKTOP === "1";

/** قسم المتجر: ما كُتب له عند إنشائه، والمتاجر الأقدم بحسب قطاعها. */
export function storeSection(section: string | null | undefined, primarySector: string): EditionId {
  if (isEditionId(section)) return section;
  return primarySector === "homeware" ? "homeware" : "warehouse";
}

/** على الخدمة المشتركة: كل قسم يرى متاجره وحدها ولا يفتح متجر قسم آخر. */
export function inThisSection(section: EditionId, combined = COMBINED, current: EditionId = EDITION.id): boolean {
  return !combined || section === current;
}

/** «مركز الهادي»: زبون واحد، واسمه ثابت، وأصنافه بأربعة أقسام. */
export const ALHADI = EDITION.id === "alhadi";

/** «كايروس للمحاسبة»: واجهة لصاحب محل لا لمحاسب. الأساسي ظاهر، والباقي مطوي أو في المستوى المتقدم. */
export const PLAIN = EDITION.id === "accounting" || ALHADI;

/** كلمات المكان للإصدار الجاري (مستودع / متجر). */
export const TERMS = EDITION.terms;

/** القطاعات التي تظهر في الواجهة لهذا المتجر: قطاع الإصدار وحده متى كان مفعّلاً. */
export function visibleSectors(tenantSectors: readonly SectorId[]): SectorId[] {
  if (EDITION.showSectorSetup) return [...tenantSectors];
  return tenantSectors.includes(EDITION.sector) ? [EDITION.sector] : tenantSectors.slice(0, 1);
}

/** هل الميزة ضمن الإصدار الجاري؟ (ما خارجه لا يظهر في الواجهة ولا تقبله الإجراءات ولا الـ API). */
export function inEdition(feature: FeatureId): boolean {
  // الربط مع أنظمة خارجية لا معنى له على جهاز بلا عنوان عام
  return editionHasFeature(EDITION, feature) && !(DESKTOP && feature === "api");
}

/** ميزة «مقفلة افتراضياً» لكنها أساس الإصدار الجاري (المحاسبة في «كايروس للمحاسبة»). */
export function defaultOnInEdition(feature: FeatureId): boolean {
  return editionDefaultOn(EDITION, feature);
}
