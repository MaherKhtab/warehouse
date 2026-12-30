// متجر على قالب مهنة يمتلئ ببضاعة مهنته نفسها، بكل خاناتها: يرى صاحبه محله حياً من أول نقرة. (البيانات العامة لا تصلح له:
// خانات قالبه إلزامية وليست فيها.) كل شيء عبر الخدمات نفسها، في معاملة واحدة: كاملة ومتوازنة، أو لا شيء.
import { DomainError } from "../db/errors";
import { inSingleTransaction, withTenant } from "../db/tenant-context";
import type { Database } from "../db/types";
import { EDITION } from "../edition";
import { EDITIONS, editionHasFeature, type EditionDef } from "../editions";
import type { FeatureId } from "../features";
import type { GalleryTemplate } from "../template-gallery";
import { goodsOf, resolveDate, type GoodsValue } from "../trade-goods";
import { createProductTemplate, createProductVariant } from "./catalog";
import { createReservation } from "./controls";
import { demoBarcode, type DemoSeedResult } from "./demo-seed";
import { seedDemoAccounting } from "./demo-seed-accounting";
import { getEnabledFeatures } from "./features";
import { createReceivingOrder, createRma } from "./inbound";
import { issueStock, receiveStock, transferStock } from "./inventory";
import { createLocation } from "./locations";
import { createPickList } from "./operations";

const ACTOR = "بيانات تجريبية";
const DAY = 86_400_000;
const day = (offset: number) => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);
const values = (v: Readonly<Record<string, GoodsValue>> = {}) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolveDate(x)]));

/** sales: البيع تكتبه الفواتير لا حركات الصرف (قسم المحاسبة): تدخل كمية تكفيها، في مكان البيع. */
export async function seedTradeGoods(db: Database, tenantId: string, t: GalleryTemplate, { sales = false, edition = EDITION }: { sales?: boolean; edition?: EditionDef } = {}): Promise<DemoSeedResult> {
  const g = goodsOf(t.id);
  return inSingleTransaction(db, async (tx) => {
    const { rows } = await withTenant(tx, tenantId, (q) =>
      q.query<{ n: number }>("SELECT ((SELECT count(*) FROM stock_locations WHERE NOT is_virtual) + (SELECT count(*) FROM product_templates))::int AS n"));
    if (Number(rows[0]?.n) > 0) throw new DomainError("VALIDATION", "البيانات التجريبية تُضاف لمتجر فارغ فقط (لا مواقع ولا أصناف)");
    const enabled = await getEnabledFeatures(tx, tenantId);
    const on = (f: FeatureId) => editionHasFeature(edition, f) && enabled.has(f);

    const [root, ...rest] = g.places;
    const main = await createLocation(tx, tenantId, { code: root![0], name: root![1], kind: "warehouse" });
    const places = [main.id];
    for (const [code, name] of rest) places.push((await createLocation(tx, tenantId, { code, name, kind: "zone", parentId: main.id })).id);
    const [, shop, store] = places as [string, string, string];

    let movements = 0;
    let barcode = 1;
    const ids: string[][] = [];
    const ago = (days: number, hour: number) => new Date(Date.now() - days * DAY - hour * 3_600_000);
    const received = { reference: "PO-1001", actor: ACTOR };
    const sold = (n: number) => ({ reference: `INV-${3000 + n}`, actor: ACTOR });

    for (const [i, p] of g.items.entries()) {
      const template = await createProductTemplate(tx, tenantId, {
        sector: t.sector, name: p.name, category: p.category, brand: p.brand, unit: p.unit, basePrice: p.price, baseCost: p.cost,
        trackLot: p.variants.some((v) => v.lots), trackSerial: p.variants.some((v) => v.serials),
        attributes: values(p.a), custom: values(p.cf),
      });
      ids.push([]);
      for (const [j, v] of p.variants.entries()) {
        const variant = await createProductVariant(tx, tenantId, {
          templateId: template.id, sku: `${g.code}-${101 + i}${p.variants.length > 1 ? `-${j + 1}` : ""}`, barcode: demoBarcode(barcode++), reorderPoint: v.min, attributes: values(v.a),
        });
        const variantId = variant.id;
        ids[i]!.push(variantId);
        const when = 21 - i;
        if (v.serials) {
          for (const serialNumber of v.serials) await receiveStock(tx, tenantId, { variantId, locationId: shop, quantity: 1, serialNumber, ...received, occurredAt: ago(when, 5) });
          movements += v.serials.length;
        } else if (v.lots) {
          // الأقدم صلاحية يخرج منه بيع سابق: القائمة التالية تبدأ به
          for (const [n, [lotCode, daysLeft, quantity]] of v.lots.entries()) {
            const lot = { variantId, lotCode, expiresOn: day(daysLeft) };
            const out = n === 0 ? Math.max(1, Math.round(quantity / 4)) : 0;
            await receiveStock(tx, tenantId, { ...lot, locationId: places[p.at ?? 1]!, quantity: quantity + out, ...received, occurredAt: ago(when, 5) });
            if (out) await issueStock(tx, tenantId, { ...lot, locationId: places[p.at ?? 1]!, quantity: out, ...sold(i), occurredAt: ago(3, 4) });
            movements += out ? 2 : 1;
          }
        } else if (sales) {
          await receiveStock(tx, tenantId, { variantId, locationId: shop, quantity: v.qty + 10, ...received, occurredAt: ago(160, 5) });
          movements++;
        } else {
          // دخل إلى المخزن، ونُقل منه إلى المحل، وبيع منه على أيام
          const out = Math.max(1, Math.min(40, Math.round(v.qty * 0.6)));
          const from = p.at === undefined ? store : places[p.at]!;
          await receiveStock(tx, tenantId, { variantId, locationId: from, quantity: v.qty + out, ...received, occurredAt: ago(when, 5) });
          const front = p.at === undefined ? shop : from;
          if (front !== from) {
            await transferStock(tx, tenantId, { variantId, fromLocationId: from, toLocationId: front, quantity: Math.ceil(v.qty / 2) + out, reference: "ترتيب المحل", actor: ACTOR, occurredAt: ago(when - 1, 3) });
            movements++;
          }
          const first = Math.ceil(out / 2);
          await issueStock(tx, tenantId, { variantId, locationId: front, quantity: first, ...sold(i), occurredAt: ago(Math.max(2, 11 - i), 4) });
          if (out > first) await issueStock(tx, tenantId, { variantId, locationId: front, quantity: out - first, ...sold(i + 20), occurredAt: ago(1 + (j % 2), 2 + j) });
          movements += out > first ? 3 : 2;
        }
      }
    }

    const at = (d: { item: number; variant?: number }) => ids[d.item]![d.variant ?? 0]!;
    if (on("reservations")) {
      const r = g.reservation;
      await createReservation(tx, tenantId, { variantId: at(r), quantity: r.qty, orderRef: "SO-5001", customer: r.customer, custom: values(r.cf) });
      if (r.pick && on("picking")) await createPickList(tx, tenantId, { reference: "PK-1001", orderRef: "SO-5001", policy: "fefo", lines: [{ variantId: at(r), quantity: r.qty }] });
    }
    if (g.receiving && on("inbound"))
      await createReceivingOrder(tx, tenantId, { reference: "PO-2001", supplier: g.receiving.supplier, expectedOn: day(g.receiving.inDays), custom: values(g.receiving.cf), lines: g.receiving.lines.map((l) => ({ variantId: at(l), expectedQty: l.qty })) });
    if (on("returns")) await createRma(tx, tenantId, { reference: "RMA-1001", customer: g.rma.customer, reason: g.rma.reason, custom: values(g.rma.cf), lines: [{ variantId: at(g.rma), quantity: g.rma.qty }] });

    return { locations: places.length, products: g.items.length, variants: ids.flat().length, movements };
  });
}

/** قسم المحاسبة: البضاعة نفسها، ومعها زبائن وفواتير وديون وشيكات. */
export const seedTradeAccounting = (db: Database, tenantId: string, t: GalleryTemplate): Promise<DemoSeedResult> =>
  seedDemoAccounting(db, tenantId, (d, id) => seedTradeGoods(d, id, t, { sales: true, edition: EDITIONS.accounting }), { scale: 12, enough: 11 });
