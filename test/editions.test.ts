// فصل الإصدارات: «منزلي» موقع مستقل من نفس النواة — هويته ومصطلحاته وميزاته وحدها، ولا أثر للمستودع فيه.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { EDITIONS, editionHasFeature, resolveEdition } from "../src/core/editions";
import { FEATURE_IDS } from "../src/core/features";
import { PRESETS } from "../src/core/presets";
import { memberDatabase } from "../src/core/db/tenant-context";
import { seedDemoHomeware } from "../src/core/services/demo-seed-homeware";
import { getShowroomItems } from "../src/core/services/showroom";
import { createTenant } from "../src/core/services/tenants";
import { colorSwatch, inferShape } from "../src/core/showroom";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";

const WMS_ONLY = ["dock", "waves", "lpn", "control_tower", "billing", "api", "slotting", "packing", "shipping", "picking", "labor", "floor_mode", "inbound", "putaway", "cross_dock", "replenishment"] as const;

describe("edition registry", () => {
  it("defaults to the warehouse edition and refuses unknown values", () => {
    expect(resolveEdition(undefined).id).toBe("warehouse");
    expect(resolveEdition(" ").id).toBe("warehouse");
    expect(resolveEdition("homeware").id).toBe("homeware");
    expect(() => resolveEdition("clothes")).toThrow(/not a known edition/);
  });

  it("keeps the warehouse edition unchanged (all features, same cookie)", () => {
    expect(FEATURE_IDS.every((f) => editionHasFeature(EDITIONS.warehouse, f))).toBe(true);
    expect(EDITIONS.warehouse.cookiePrefix).toBe("warehouse");
  });

  it("gives homeware its own identity, sector and store tools only", () => {
    const h = EDITIONS.homeware;
    expect(h.sector).toBe("homeware");
    expect(h.name).toBe("منزلي");
    expect(h.cookiePrefix).not.toBe(EDITIONS.warehouse.cookiePrefix);
    expect(h.localDbDir).not.toBe(EDITIONS.warehouse.localDbDir);
    for (const f of WMS_ONLY) expect(editionHasFeature(h, f), f).toBe(false);
    for (const f of ["returns", "reservations", "transfers", "cycle_counts", "kits", "labels", "voice", "offline", "analytics", "export"] as const) {
      expect(editionHasFeature(h, f), f).toBe(true);
    }
    // كل نص وهوية يراها الزبون بلا كلمة «مستودع»
    const visible = JSON.stringify({ ...h.terms, name: h.name, fullName: h.fullName, tagline: h.tagline, share: h.shareTitle, d: h.shareDescription, alt: h.ogAlt });
    expect(visible).not.toMatch(/مستودع/);
    expect(Object.values(h.icons).every((p) => p.startsWith("/brand/homeware/"))).toBe(true);
  });

  it("homeware preset supports serial-numbered small appliances with warranty", () => {
    expect(PRESETS.homeware.features.serialTracking).toBe(true);
    expect(PRESETS.homeware.features.warranty).toBe(true);
    expect(PRESETS.homeware.fields.some((f) => f.key === "power_watts")).toBe(true);
  });
});

describe("running as the homeware edition", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("hides WMS pages as not found and keeps store pages", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_EDITION", "homeware");
    vi.resetModules();
    const { isRouteOutsideEdition } = await import("../src/core/edition-routes");
    for (const path of ["/yard", "/waves/123", "/tower", "/lpn", "/billing", "/integrations", "/slotting", "/floor", "/tasks", "/inbound"]) {
      expect(isRouteOutsideEdition(path), path).toBe(true);
    }
    for (const path of ["/", "/stock", "/catalog/abc", "/locations", "/transfers", "/reservations", "/returns", "/counts", "/labels", "/reports", "/audit", "/settings/members"]) {
      expect(isRouteOutsideEdition(path), path).toBe(false);
    }
  });

  it("uses shop wording and its own brand assets only", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_EDITION", "homeware");
    vi.resetModules();
    const { TERMS, EDITION } = await import("../src/core/edition");
    const { domainErrorMessage } = await import("../src/core/db/error-messages");
    const { DomainError } = await import("../src/core/db/errors");
    const { isForeignBrandAsset } = await import("../src/proxy");
    expect(EDITION.id).toBe("homeware");
    expect(TERMS.yourPlace).toBe("متجرك");
    for (const code of ["TENANT_MISMATCH", "LAST_OWNER", "NOT_A_MEMBER", "FORBIDDEN_ROLE", "PLAN_LIMIT", "FEATURE_DISABLED", "SUBSCRIPTION_INACTIVE"] as const) {
      const msg = domainErrorMessage(new DomainError(code, "x"));
      expect(msg, code).not.toMatch(/مستودع/);
      expect(msg, code).not.toBe("x");
    }
    expect(isForeignBrandAsset("/brand/homeware/og.jpg")).toBe(false);
    expect(isForeignBrandAsset("/brand/warehouse/x.png")).toBe(true);
    expect(isForeignBrandAsset("/og-cover.jpg")).toBe(true);
    expect(isForeignBrandAsset("/icon-192.png")).toBe(true);
  });

  it("filters store features to the edition (UI, actions and API share this)", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_EDITION", "homeware");
    vi.resetModules();
    const { inEdition } = await import("../src/core/edition");
    const { editionFeatures } = await import("../src/core/features");
    expect(inEdition("waves")).toBe(false);
    expect(inEdition("kits")).toBe(true);
    expect(editionFeatures().map((f) => f.id)).not.toContain("dock");
  });
});

describe("showroom from the store's own catalog", () => {
  let db: TestDb;
  beforeAll(async () => {
    db = await createTestDb();
  });
  afterAll(async () => {
    await db.close();
  });

  it("infers shapes and colors from Arabic names", () => {
    expect(inferShape({ name: "طنجرة ضغط", category: "أواني" })).toBe("pot");
    expect(inferShape({ name: "غلاية ماء" })).toBe("kettle");
    expect(inferShape({ name: "شيء", isKit: true })).toBe("set");
    expect(inferShape({ name: "جهاز غير معروف", trackSerial: true })).toBe("kettle");
    expect(colorSwatch("أسود مطفي")).toBe("#2b2a2e");
    expect(colorSwatch("لون غريب")).toBe("#8f9db3");
  });

  it("lists the tenant's most-stocked items with real prices, isolated per store", async () => {
    const user = await createTestUser(db, "showroom");
    const tenant = await createTenant(db.app, { slug: `show-${user.id.slice(0, 6)}`, name: "عرض", sectors: ["homeware"], ownerUserId: user.id });
    const mdb = memberDatabase(db.app, user.id, tenant.id);
    expect(await getShowroomItems(mdb, tenant.id)).toEqual([]);
    await seedDemoHomeware(mdb, tenant.id);
    const items = await getShowroomItems(mdb, tenant.id);
    expect(items.length).toBe(9);
    // المعرض لا يعرض إلا ما يُعرف شكله: المصابيح (الأكثر رصيداً) تُستبعد بدل أن تُرسم علباً
    expect(items.map((i) => i.name)).not.toContain("مصباح LED موفر 12 واط");
    expect(items.every((i) => i.shape !== "jar" || /علب|منظف/.test(i.name))).toBe(true);
    const all = await getShowroomItems(mdb, tenant.id, 50);
    expect(all.findIndex((i) => i.shape === "kettle")).toBeGreaterThan(all.findIndex((i) => i.shape === "plate"));
    const kettle = all.find((i) => i.shape === "kettle");
    expect(kettle).toMatchObject({ serial: true, warrantyMonths: 24 });
    expect(Number(kettle!.price)).toBe(129);

    const other = await createTestUser(db, "showroom-b");
    const t2 = await createTenant(db.app, { slug: `show-b-${other.id.slice(0, 6)}`, name: "آخر", sectors: ["homeware"], ownerUserId: other.id });
    expect(await getShowroomItems(memberDatabase(db.app, other.id, t2.id), t2.id)).toEqual([]);
  });
});

describe("the standalone accounting edition («كايروس للمحاسبة»)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("has its own identity and keeps the store tools an accounting client needs, without the WMS", () => {
    const a = EDITIONS.accounting;
    expect(a.name).toBe("كايروس للمحاسبة");
    expect(a.cookiePrefix).not.toBe(EDITIONS.warehouse.cookiePrefix);
    expect(a.localDbDir).not.toBe(EDITIONS.homeware.localDbDir);
    expect(a.homePath).toBe("/accounting");
    for (const f of WMS_ONLY) expect(editionHasFeature(a, f), f).toBe(false);
    for (const f of ["accounting", "voice", "offline", "export", "returns"] as const) expect(editionHasFeature(a, f), f).toBe(true);
    expect(Object.values(a.icons).every((p) => p.startsWith("/brand/accounting/"))).toBe(true);
    expect(JSON.stringify({ ...a.terms, n: a.name, f: a.fullName, t: a.tagline, d: a.shareDescription })).not.toMatch(/مستودع/);
  });

  it("accounting is on by default there (opt-in elsewhere), and the owner can still switch it off", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_EDITION", "accounting");
    vi.resetModules();
    const { isFeatureOn } = await import("../src/core/services/features");
    expect(isFeatureOn("accounting", new Map())).toBe(true);
    expect(isFeatureOn("accounting", new Map([["accounting", false]]))).toBe(false);
    vi.unstubAllEnvs();
    vi.stubEnv("NEXT_PUBLIC_APP_EDITION", "warehouse");
    vi.resetModules();
    const w = await import("../src/core/services/features");
    expect(w.isFeatureOn("accounting", new Map())).toBe(false);
  });
});
