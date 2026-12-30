// القالب يصل مع الطلب، وعدّاد صفحات المهن: أرقام صحيحة، وكتابة واحدة لا توقظ القاعدة مع كل زائر.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { askedTrade, trialEntry, trialMessage, trialPath } from "../src/components/gallery/links";
import { EDITIONS } from "../src/core/editions";
import { parseVisit } from "../src/core/gallery-visit";
import { createSiteAccount } from "../src/core/services/accounts";
import { applyTemplateNamed, listCustomers, previewCommand, runCommand, type ConsoleSite, type PlanReply } from "../src/core/services/console";
import { getTenantCustomization } from "../src/core/services/customization";
import { addVisits, visitReport, type VisitCount } from "../src/core/services/gallery-visits";
import { GALLERY } from "../src/core/template-gallery";
import { isOtherShell, proxy } from "../src/proxy";
import { acceptVisit, VisitBuffer } from "../src/server/gallery-visits";
import { route } from "../scripts/sections.mjs";
import { NextRequest } from "next/server";
import { createTestDb, type TestDb } from "./helpers/db";

let db: TestDb;
beforeAll(async () => { db = await createTestDb(); }, 60_000);
afterAll(() => db.close());

describe("the trade travels with the trial request", () => {
  it("survives the section entry link for every trade, and lands in the message", () => {
    for (const t of GALLERY) {
      const section = t.sites[0]!;
      const landed = route(trialEntry(t));
      expect(landed).toMatchObject({ section, entry: true, to: trialPath(t) });
      const trade = new URL(`https://x.test${landed.to}`).searchParams.get("trade");
      expect(askedTrade(trade, section)).toBe(t);
      expect(trialMessage(section, askedTrade(trade, section))).toContain(`قالب «${t.name}»`);
    }
  });
  it("ignores an unknown trade, or one that does not fit the section", () => {
    expect([askedTrade("nope", "warehouse"), askedTrade(["food"], "warehouse"), askedTrade(undefined, "warehouse"), askedTrade("homeware", "warehouse")]).toEqual([null, null, null, null]);
    expect(trialMessage("warehouse", null)).toBe("مرحباً، أريد تجربة المستودع مجاناً ثلاثة أيام.");
  });

  it("the account is born on its template: in its history, undoable, and nobody else is touched", async () => {
    const make = (n: number, section: "warehouse" | "homeware") =>
      createSiteAccount(db.owner, { name: "ليث", email: `new${n}@k.test`, password: "PASS-NEW-1234", storeName: "محل الشام", section, whatsapp: null, actor: "o@k.test" });
    const site = (id: "warehouse" | "homeware"): ConsoleSite => ({ id, edition: EDITIONS[id], admin: db.owner, shared: true });
    const other = await make(1, "warehouse");
    for (const [n, id, section] of [[2, "auto-parts", "warehouse"], [3, "building", "warehouse"], [4, "appliances", "homeware"]] as const) {
      const t = GALLERY.find((x) => x.id === id)!;
      const r = await make(n, section);
      expect(await applyTemplateNamed(site(section), r.tenantId!, t.name, { email: "o@k.test" })).toBe(true);
      expect((await getTenantCustomization(db.app, r.tenantId!)).customFields.map((f) => f.key).sort()).toEqual(t.snapshot.customFields.map((f) => f.key).sort());
    }
    expect((await getTenantCustomization(db.app, other.tenantId!)).customFields).toEqual([]);
    const { no } = (await listCustomers([site("warehouse")])).customers.find((c) => c.name === "محل الشام" && c.no === 2)!;
    const undo = `تراجع عن آخر تغيير عند زبون ${no}`;
    await runCommand([site("warehouse")], undo, ((await previewCommand([site("warehouse")], undo)) as PlanReply).token);
    const undone = (await listCustomers([site("warehouse")])).customers.find((c) => c.no === no)!;
    expect((await getTenantCustomization(db.app, undone.tenantId)).customFields.filter((f) => f.active)).toEqual([]);
    expect(await applyTemplateNamed(site("warehouse"), other.tenantId!, "قالب لا وجود له")).toBe(false);
  }, 60_000);
});

describe("counting visits", () => {
  it("accepts only real trades and kinds", () => {
    expect(parseVisit("auto-parts view")).toEqual({ trade: "auto-parts", kind: "view" });
    expect(parseVisit("all view\n")).toEqual({ trade: "all", kind: "view" });
    for (const bad of ["", "auto-parts", "nope view", "food buy", "food view x", "food  view", "'; drop table view"]) expect([bad, parseVisit(bad)]).toEqual([bad, null]);
  });

  it("adds up per day, ranks by interest, and the shop's role cannot read it", async () => {
    const row = (day: string, trade: string, kind: "view" | "ask", n: number): VisitCount => ({ day, trade, kind, n });
    await addVisits(db.owner, [row("2026-12-01", "food", "view", 9), row("2026-12-29", "food", "view", 2), row("2026-12-29", "auto-parts", "view", 5), row("2026-12-29", "all", "view", 7)]);
    await addVisits(db.owner, [row("2026-12-29", "auto-parts", "view", 1), row("2026-12-30", "auto-parts", "ask", 2)]);
    const r = await visitReport(db.owner, "2026-12-24");
    expect(r.trades.slice(0, 2)).toEqual([{ id: "auto-parts", name: "قطع سيارات", views: 6, asks: 2 }, { id: "food", name: "مواد غذائية", views: 2, asks: 0 }]);
    expect([r.trades.length, r.views, r.asks, r.index]).toEqual([GALLERY.length, 8, 2, 7]);
    expect((await visitReport(db.owner, "2026-12-01")).trades[0]).toMatchObject({ id: "food", views: 11 });
    await expect(db.app.transaction((tx) => tx.query("SELECT 1 FROM gallery_visits"))).rejects.toThrow(/permission denied/);
  });

  describe("the buffer", () => {
    beforeEach(() => void vi.useFakeTimers({ now: new Date("2026-12-30T10:00:00Z") }));
    afterEach(() => void vi.useRealTimers());
    const setup = () => {
      const writes: VisitCount[][] = [];
      let broken = false;
      const b = new VisitBuffer(async (rows) => { if (broken) throw new Error("asleep"); writes.push(rows); });
      return { writes, b, fail: (v: boolean) => { broken = v; } };
    };
    const sum = (w: VisitCount[][]) => w.flat().reduce((s, r) => s + r.n, 0);

    it("a scattered campaign writes once, ten quiet minutes after the last visitor", async () => {
      const { writes, b } = setup();
      for (let i = 0; i < 6; i++) { b.add({ trade: "food", kind: "view" }); await vi.advanceTimersByTimeAsync(6 * 60_000); }
      expect(writes).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(5 * 60_000);
      expect(writes).toEqual([[{ trade: "food", kind: "view", day: "2026-12-30", n: 6 }]]);
      await vi.advanceTimersByTimeAsync(60 * 60_000);
      expect(writes).toHaveLength(1);
    });
    it("never holds for long, nor holds many", async () => {
      const { writes, b } = setup();
      for (let i = 0; i < 12; i++) { b.add({ trade: "food", kind: "view" }); await vi.advanceTimersByTimeAsync(5 * 60_000); }
      expect(sum(writes)).toBeGreaterThanOrEqual(10);
      const c = setup();
      for (let i = 0; i < 60; i++) c.b.add({ trade: "phones", kind: "view" });
      await vi.advanceTimersByTimeAsync(0);
      expect([c.writes.length, sum(c.writes)]).toEqual([2, 50]);
    });
    it("loses nothing when the database does not answer", async () => {
      const { writes, b, fail } = setup();
      const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
      fail(true);
      b.add({ trade: "food", kind: "ask" });
      await b.flush();
      b.add({ trade: "food", kind: "ask" });
      fail(false);
      await vi.advanceTimersByTimeAsync(11 * 60_000);
      expect(writes).toEqual([[{ trade: "food", kind: "ask", day: "2026-12-30", n: 2 }]]);
      quiet.mockRestore();
    });
    it("counts a visit after midnight in Damascus on its own day", async () => {
      const { writes, b } = setup();
      b.add({ trade: "food", kind: "view" }, Date.parse("2026-12-30T20:59:00Z"));
      b.add({ trade: "food", kind: "view" }, Date.parse("2026-12-30T21:01:00Z"));
      await b.flush();
      expect(writes[0]!.map((r) => r.day)).toEqual(["2026-12-30", "2026-12-31"]);
    });
  });

  it("the endpoint takes visits from our pages only, answers readably, and limits one address", async () => {
    const got: string[] = [];
    const buffer = { add: (v: { trade: string; kind: string }) => void got.push(`${v.trade} ${v.kind}`) } as unknown as VisitBuffer;
    const post = (body: string, headers: Record<string, string>) => acceptVisit(new Request("https://x.test/api/gallery", { method: "POST", body, headers }), buffer);
    const ours = { origin: "https://maherkhtab.github.io", "x-forwarded-for": "1.1.1.1" };
    const ok = await post("food view", ours);
    expect([ok.status, ok.headers.get("access-control-allow-origin")]).toEqual([204, "https://maherkhtab.github.io"]);
    expect((await post("food ask", { "sec-fetch-site": "same-origin", "x-forwarded-for": "2.2.2.2" })).status).toBe(204);
    expect((await post("food view", { origin: "https://evil.test" })).status).toBe(403);
    expect((await post("food view", {})).status).toBe(403);
    expect((await post("nope view", ours)).status).toBe(400);
    expect((await post("x".repeat(100_000), ours)).status).toBe(400);
    expect(got).toEqual(["food view", "food ask"]);
    const many = await Promise.all(Array.from({ length: 80 }, () => post("food view", ours)));
    expect(many.filter((r) => r.status === 429).length).toBeGreaterThan(15);
    expect((await post("food view", { ...ours, "x-forwarded-for": "3.3.3.3" })).status).toBe(204);
  });

  it("is open without a session on the sites, and absent from the apps", () => {
    expect(proxy(new NextRequest("https://x.test/api/gallery", { method: "POST" })).headers.get("location")).toBeNull();
    expect(proxy(new NextRequest("https://x.test/api/galleryx")).headers.get("location")).toContain("/login");
    expect([isOtherShell("/api/gallery", true), isOtherShell("/api/gallery", false)]).toEqual([true, false]);
  });
});
