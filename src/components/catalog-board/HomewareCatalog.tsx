// الخادم: يجهّز لوحة الأصناف لـ«منزلي» — الصفوف من الدفتر الفعلي، الشجرة والتصفية، ورسم الباركود على الخادم.
import { count } from "@/lib/arabic";
import { variantCode, type LabelOptions } from "@/core/barcode/labels";
import { visibleSectors } from "@/core/edition";
import { hasRole } from "@/core/roles";
import { buildCategoryTree, filterBoardRows, listBoardRows } from "@/core/services/catalog-board";
import { getTenantCustomization } from "@/core/services/customization";
import { getPriceFx, getUsdPricing } from "@/core/services/usd-pricing";
import { TemplateForm } from "@/components/catalog/TemplateForm";
import { requireStore } from "@/server/auth/session";
import { renderBarcodeSvg } from "@/server/barcode-svg";
import { CatalogBoard, type BoardItem } from "./CatalogBoard";

const PAGE = 60;
const MAX = 500;
const AUTO: LabelOptions = { symbology: "auto", showName: true, showPrice: true, showAttributes: false };

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export async function HomewareCatalog({ searchParams }: { searchParams: Promise<Params> }) {
  const ctx = await requireStore();
  const sp = await searchParams;
  const filter = {
    category: one(sp.cat).slice(0, 120),
    q: one(sp.q).slice(0, 80),
    inStock: one(sp.stock) === "1",
    brand: one(sp.brand).slice(0, 60),
  };
  const [rows, customization, fx, priceFx] = await Promise.all([listBoardRows(ctx.db, ctx.tenant.id), getTenantCustomization(ctx.db, ctx.tenant.id), getUsdPricing(ctx.db, ctx.tenant.id), getPriceFx(ctx.db, ctx.tenant.id)]);
  const tree = buildCategoryTree(rows);
  // ترتيب الجدول كترتيب الشجرة: التصنيف الأكبر أولاً، ثم فروعه بترتيبها، ثم الاسم
  const order = new Map<string, number>();
  tree.forEach((n, i) => {
    order.set(n.name, i * 1000);
    n.children.forEach((c, j) => order.set(c.path, i * 1000 + j + 1));
  });
  const rank = (r: (typeof rows)[number]) => order.get(r.child ? `${r.parent} › ${r.child}` : r.parent) ?? order.get(r.parent) ?? 1e9;
  const matched = filterBoardRows(rows, { ...filter, usdRate: fx.rate });
  // مع البحث: الأقرب أولاً كما رتّبه المحرك. بلا بحث: بترتيب الشجرة
  const filtered = filter.q ? matched : matched.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, "ar"));
  const visible = filtered.slice(0, one(sp.all) === "1" ? MAX : PAGE);
  const items: BoardItem[] = visible.map((r) => ({
    ...r,
    svg: renderBarcodeSvg(variantCode({ id: r.variantId, sku: r.sku, barcode: r.barcode, name: r.name, price: String(r.price), attributesText: null }, AUTO)),
  }));

  const leafCount = tree.reduce((n, c) => n + Math.max(1, c.children.length), 0);
  const units = new Set(rows.flatMap((r) => [r.unitLabel, ...r.uoms.map((u) => u.label)]));
  const subtitle = rows.length
    ? `${count(rows.length, "item")} · ${count(leafCount, "category")} · ${count(units.size, "measure")}`
    : "لا أصناف بعد";
  const brands = [...new Set(rows.map((r) => r.brand).filter((b): b is string => Boolean(b)))].sort((a, b) => a.localeCompare(b, "ar"));
  const categories = [...new Set(rows.map((r) => r.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ar"));
  const canManage = hasRole(ctx.role, "manager");
  const sectors = visibleSectors(ctx.tenant.sectors);

  return (
    <CatalogBoard
      items={items}
      tree={tree}
      total={rows.length}
      filteredTotal={filtered.length}
      filter={filter}
      brands={brands}
      categories={categories}
      canManage={canManage}
      subtitle={subtitle}
      newItemForm={canManage ? <TemplateForm sectors={sectors} defaultSector={sectors[0] ?? ctx.tenant.primarySector} customization={customization} fx={priceFx} /> : null}
    />
  );
}
