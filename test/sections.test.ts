// الأقسام الثلاثة على خدمة واحدة: التوجيه، وعزل متاجر كل قسم، ووسم المتجر بقسمه.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compressStatic, ownerOfAsset, route, toEvict } from "../scripts/sections.mjs";
import { withTenant, memberDatabase } from "../src/core/db/tenant-context";
import { inThisSection, storeSection } from "../src/core/edition";
import { createTenant } from "../src/core/services/tenants";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb();
}, 60_000);
afterAll(async () => {
  await db.close();
});

describe("section routing", () => {
  it("enters a section by its link, then follows the cookie; unknown values fall back to the warehouse", () => {
    expect(route("/manzili/?utm=1")).toEqual({ section: "homeware", entry: true, to: "/" });
    expect(route("/kairos-accounting", { cookie: "kairos_site=homeware" })).toMatchObject({ section: "accounting", entry: true });
    expect(route("/accounting", { cookie: "a=1; kairos_site=accounting" })).toEqual({ section: "accounting", entry: false });
    expect(route("/accounting", { cookie: "kairos_section=accounting" }).section).toBe("accounting"); // زائر قديم
    expect(route("/", { cookie: "kairos_site=constructor" })).toEqual({ section: "warehouse", entry: false });
    expect(route("/", { cookie: "xkairos_site=homeware" })).toEqual({ section: "warehouse", entry: false });
    expect(route("/manzilix")).toEqual({ section: "warehouse", entry: false });
  });

  it("an open page keeps its own section whatever another tab chose", () => {
    const cookie = "kairos_site=warehouse";
    expect(route("/accounting?_rsc=1", { cookie, "x-deployment-id": "accounting-abc123" }).section).toBe("accounting");
    expect(route("/api/assist", { cookie, "x-kairos-section": "homeware" }).section).toBe("homeware");
    expect(route("/stock", { cookie, "x-deployment-id": "evil-1" }).section).toBe("warehouse");
  });

  it("an entry link may name a page inside the site only", () => {
    expect(route("/almustawda?to=/signup")).toMatchObject({ section: "warehouse", to: "/signup" });
    for (const bad of ["//evil.com", "/\\evil.com", "https://evil.com", "javascript:1"]) expect(route(`/almustawda?to=${encodeURIComponent(bad)}`)).toMatchObject({ to: "/" });
  });

  it("serves a build file from the section that owns it, and never leaves the build folder", () => {
    const only = (dist: string) => (p: unknown) => String(p).replace(/\\/g, "/").startsWith(`${dist}/static/`);
    expect(ownerOfAsset("/_next/static/chunks/a.js", "warehouse", only(".next-homeware"))).toBe("homeware");
    expect(ownerOfAsset("/_next/static/chunks/a.js", "accounting", () => false)).toBe("accounting");
    expect(ownerOfAsset("/_next/static/%2e%2e/%2e%2e/x", "warehouse", () => true)).toBe("warehouse");
    expect(ownerOfAsset("/stock", "homeware", () => true)).toBe("homeware");
  });
});

describe("small servers", () => {
  it("closes the idle, least recently used extra section only when there is no room", () => {
    const a = { id: "homeware", open: 0, last: 10 };
    const b = { id: "accounting", open: 1, last: 5 };
    expect(toEvict([], 1)).toBeNull();
    expect(toEvict([a], 2)).toBeNull();
    expect(toEvict([a], 1)).toBe("homeware");
    expect(toEvict([b, a], 2)).toBe("homeware");
    expect(toEvict([{ ...b, open: 0 }, a], 2)).toBe("accounting");
  });
});

describe("store sections", () => {
  it("older stores follow their sector; a combined site shows only its own", () => {
    expect(storeSection(null, "homeware")).toBe("homeware");
    expect(storeSection("bogus", "warehouse")).toBe("warehouse");
    expect(storeSection("accounting", "warehouse")).toBe("accounting");
    expect(inThisSection("accounting", true, "warehouse")).toBe(false);
    expect(inThisSection("homeware", true, "homeware")).toBe(true);
    expect(inThisSection("accounting", false, "warehouse")).toBe(true); // المواقع المنفصلة بلا تصفية
  });

  it("a new store remembers its section", async () => {
    const u = await createTestUser(db, "sec");
    const t = await createTenant(db.app, { slug: "sec-a", name: "حسابات", sectors: ["warehouse"], ownerUserId: u.id, section: "accounting" });
    const { rows } = await withTenant(memberDatabase(db.app, u.id, t.id), t.id, (tx) => tx.query<{ s: string }>("SELECT settings->>'section' AS s FROM tenants"));
    expect(rows[0]!.s).toBe("accounting");
  });
});

describe("compressStatic", () => {
  it("compresses scripts and styles once, readable by the browser, and leaves the originals", () => {
    const dir = mkdtempSync(join(tmpdir(), "static-"));
    mkdirSync(join(dir, "chunks"));
    writeFileSync(join(dir, "chunks", "a.js"), "كايروس();".repeat(200));
    writeFileSync(join(dir, "b.woff2"), "font");
    compressStatic(dir);
    expect(brotliDecompressSync(readFileSync(join(dir, "chunks", "a.js.br"))).toString()).toBe(readFileSync(join(dir, "chunks", "a.js"), "utf8"));
    expect(existsSync(join(dir, "b.woff2.br"))).toBe(false);
  });
});
