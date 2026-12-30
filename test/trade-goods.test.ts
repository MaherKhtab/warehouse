// بضاعة كل مهنة: تُقبل كلها في قالبها، وتملأ متجراً حقيقياً في كل قسم، بدفتر متوازن وما ينقص وما تقترب صلاحيته.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conditionError, resolveForm, visibleFields } from "../src/core/customization";
import { customizationOf } from "../src/core/customization-snapshot";
import { memberDatabase, withTenant } from "../src/core/db/tenant-context";
import { EDITIONS } from "../src/core/editions";
import { isShown } from "../src/core/field-rules";
import { getPreset } from "../src/core/presets";
import { verifyAccounting } from "../src/core/services/accounting/reports";
import { listTemplates } from "../src/core/services/catalog";
import { applyTemplateNamed, type ConsoleSite } from "../src/core/services/console";
import { getCustomValues, getTenantCustomization } from "../src/core/services/customization";
import { seedTradeAccounting, seedTradeGoods } from "../src/core/services/demo-seed-trade";
import { listLowStock, verifyLedger } from "../src/core/services/inventory";
import { createTenant } from "../src/core/services/tenants";
import { GALLERY } from "../src/core/template-gallery";
import { goodsOf } from "../src/core/trade-goods";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";

let db: TestDb;
beforeAll(async () => { db = await createTestDb(); }, 60_000);
afterAll(() => db.close());

describe.each(GALLERY.map((t) => [t.name, t] as const))("%s", (_, t) => {
  const g = goodsOf(t.id);
  const c = customizationOf(t.snapshot);
  const fields = (form: "template" | "variant") => visibleFields(resolveForm(form, [getPreset(t.sector)], c));

  it("every item fills the trade's own fields: nothing unknown, nothing hidden, no condition ignored", () => {
    expect(g.items).toHaveLength(8);
    for (const p of g.items) {
      const all = { ...Object.fromEntries(Object.entries(p.a ?? {}).map(([k, v]) => [`attr:${k}`, v])), ...Object.fromEntries(Object.entries(p.cf ?? {}).map(([k, v]) => [`cf:${k}`, v])) };
      const known = fields("template");
      expect([p.name, Object.keys(all).filter((k) => !known.some((f) => f.id === k))]).toEqual([p.name, []]);
      // ما ظهر بشرط وهو إلزامي مملوء، وما لم يظهر ليس فيه شيء
      for (const f of known.filter((x) => x.custom)) {
        expect(conditionError(f.custom!, [getPreset(t.sector)], c)).toBeNull();
        const shown = isShown(f.custom!.rules, all);
        if (!shown) expect([p.name, f.id, all[f.id]]).toEqual([p.name, f.id, undefined]);
        else if (f.required) expect([p.name, f.id, all[f.id] !== undefined]).toEqual([p.name, f.id, true]);
      }
      for (const v of p.variants) {
        expect(Object.keys(v.a ?? {}).filter((k) => !fields("variant").some((f) => f.id === `attr:${k}`))).toEqual([]);
        if (v.serials) expect([p.name, v.serials.length]).toEqual([p.name, v.qty]);
        if (v.lots) expect([p.name, v.lots.reduce((s, l) => s + l[2], 0)]).toEqual([p.name, v.qty]);
      }
    }
  });

  it.each(t.sites)("fills a new store in %s with one click", async (siteId) => {
    const e = EDITIONS[siteId];
    const user = (await createTestUser(db, `g${t.id}`)).id;
    const { id } = await createTenant(db.app, { slug: `g-${t.id}-${siteId}`, name: "محل", sectors: [e.sector], ownerUserId: user });
    expect(await applyTemplateNamed({ id: siteId, edition: e, admin: db.owner } as ConsoleSite, id, t.name)).toBe(true);
    const d = memberDatabase(db.app, user, id);
    const r = await (siteId === "accounting" ? seedTradeAccounting(d, id, t) : seedTradeGoods(d, id, t));
    expect(r).toMatchObject({ products: 8, variants: g.items.reduce((s, p) => s + p.variants.length, 0) });

    const items = await listTemplates(d, id);
    expect(items.map((x) => x.name).sort()).toEqual(g.items.map((p) => p.name).sort());
    const saved = await getCustomValues(d, id, "template", items.map((x) => x.id));
    for (const p of g.items) expect(Object.keys(saved.get(items.find((x) => x.name === p.name)!.id) ?? {}).sort()).toEqual(Object.keys(p.cf ?? {}).sort());

    // الدفتر متوازن، والرصيد النهائي هو المكتوب في بضاعة المهنة (في المحاسبة تنقصه الفواتير)
    expect(await verifyLedger(d, id)).toEqual([]);
    const left = await withTenant(d, id, async (tx) => (await tx.query<{ sku: string; q: string }>("SELECT v.sku, coalesce(sum(s.quantity), 0)::text AS q FROM product_variants v LEFT JOIN stock_items s ON s.variant_id = v.id AND s.location_id IN (SELECT id FROM stock_locations WHERE NOT is_virtual) GROUP BY v.sku")).rows);
    const want = g.items.flatMap((p, i) => p.variants.map((v, j) => [`${g.code}-${101 + i}${p.variants.length > 1 ? `-${j + 1}` : ""}`, v] as const));
    for (const [sku, v] of want) {
      const q = Number(left.find((x) => x.sku === sku)!.q);
      if (siteId === "accounting" && !v.lots && !v.serials) expect(q).toBeLessThanOrEqual(v.qty + 20);
      else expect([sku, q]).toEqual([sku, v.qty]);
    }
    if (siteId !== "accounting") expect((await listLowStock(d, id)).length).toBeGreaterThan(0);
    else {
      expect(await verifyAccounting(d, id)).toEqual({ balanceDiscrepancies: 0, unbalancedEntries: 0, ok: true });
      const invoices = await withTenant(d, id, async (tx) => Number((await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM acc_invoices")).rows[0]!.n));
      expect([t.name, invoices > 5]).toEqual([t.name, true]);
    }
    expect((await getTenantCustomization(d, id)).customFields.length).toBeGreaterThan(0);
  }, 90_000);
});
