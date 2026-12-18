// صفحات كل ميزة: ما ليس من ميزات الإصدار الجاري يُعامَل كصفحة غير موجودة (404)،
// فلا يعرف زبون «منزلي» أن هناك أرصفة أو موجات أو برج مراقبة. القفل الفعلي في الخادم (getEnabledFeatures).
import { inEdition } from "./edition";
import type { FeatureId } from "./features";

export const FEATURE_ROUTES: Readonly<Record<string, FeatureId>> = {
  "/tower": "control_tower",
  "/floor": "floor_mode",
  "/tasks": "labor",
  "/yard": "dock",
  "/inbound": "inbound",
  "/returns": "returns",
  "/controls": "quarantine",
  "/reservations": "reservations",
  "/transfers": "transfers",
  "/counts": "cycle_counts",
  "/lpn": "lpn",
  "/waves": "waves",
  "/picking": "picking",
  "/packing": "packing",
  "/shipping": "shipping",
  "/labels": "labels",
  "/slotting": "slotting",
  "/audit": "audit_log",
  "/integrations": "api",
  "/billing": "billing",
  "/export": "export",
  "/accounting": "accounting",
};

/** الميزة التي يتبعها المسار (أول مقطع)، أو null لصفحة عامة. */
export function routeFeature(pathname: string): FeatureId | null {
  const first = `/${pathname.split("/")[1] ?? ""}`;
  return FEATURE_ROUTES[first] ?? null;
}

/** هل المسار خارج الإصدار الجاري؟ */
export function isRouteOutsideEdition(pathname: string): boolean {
  const feature = routeFeature(pathname);
  return feature !== null && !inEdition(feature);
}
