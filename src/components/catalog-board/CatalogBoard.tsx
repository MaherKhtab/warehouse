"use client";
// لوحة الأصناف في «منزلي»: شجرة التصنيفات، جدول بالباركود والوحدات والرصيد والسعر والحالة، تحديد متعدد
// بشريط إجراءات عائم، معاينة حية لملصقات الباركود، وتعديل الأسعار جماعياً مع معاينة قبل الحفظ.
// التصفية في الرابط (يمكن مشاركته وحفظه)، والتحديد حالة محلية فقط. الكتابة عبر Server Actions للمدير والمالك.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  PERCENT_MAX,
  PERCENT_MIN,
  ROUNDING_STEPS,
  STOCK_STATUS_LABELS,
  adjustedPrice,
  categoryLook,
  type CategoryTone,
  type RoundingStep,
  type StockStatus,
} from "@/core/catalog-board";
import { packIds } from "@/core/barcode/labels";
import { count } from "@/lib/arabic";
import { chipsOf, understandQuery } from "@/lib/search/query";
import type { BoardRow, CategoryNode } from "@/core/services/catalog-board";
import { LiveSearch } from "@/components/catalog/CatalogSearch";
import { Icon, type IconName } from "@/components/shell/icons";
import { FactsLine } from "@/components/ui/FactsLine";
import { FormStatus, SubmitButton } from "@/components/ui/form";
import { btn, inputClass } from "@/components/ui/styles";
import { useFormAction } from "@/components/ui/use-form-action";
import { adjustPricesAction, moveToCategoryAction } from "@/server/actions/catalog-board";

export type BoardItem = BoardRow & { svg: string | null };

export interface BoardFilterState {
  category: string;
  q: string;
  inStock: boolean;
  brand: string;
}

const price = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const whole = new Intl.NumberFormat("en-US");

const TONES: Record<CategoryTone, string> = {
  sky: "bg-sky-500/10 text-sky-600",
  amber: "bg-amber-500/15 text-amber-600",
  emerald: "bg-emerald-500/10 text-emerald-600",
  violet: "bg-violet-500/10 text-violet-600",
  rose: "bg-rose-500/10 text-rose-600",
  teal: "bg-teal-500/10 text-teal-300",
  orange: "bg-orange-500/10 text-orange-300",
  slate: "bg-ink-900/5 text-ink-600",
};

const STATUS: Record<StockStatus, string> = {
  in: "bg-emerald-500/10 text-emerald-700",
  low: "bg-amber-500/15 text-amber-700",
  out: "bg-rose-500/10 text-rose-700",
};

function CategoryTile({ name, size = "md" }: { name: string; size?: "sm" | "md" }) {
  const look = categoryLook(name);
  return (
    <span className={`flex shrink-0 items-center justify-center rounded-xl ${TONES[look.tone]} ${size === "sm" ? "size-7" : "size-10"}`}>
      <Icon name={look.icon as IconName} className={size === "sm" ? "size-4" : "size-5"} />
    </span>
  );
}

function hrefFor(f: BoardFilterState, patch: Partial<BoardFilterState>): string {
  const next = { ...f, ...patch };
  const p = new URLSearchParams();
  if (next.category) p.set("cat", next.category);
  if (next.q) p.set("q", next.q);
  if (next.inStock) p.set("stock", "1");
  if (next.brand) p.set("brand", next.brand);
  const s = p.toString();
  return s ? `/catalog?${s}` : "/catalog";
}

function labelsHref(ids: readonly string[]): string {
  if (ids.length === 0) return "/labels";
  return `/labels?v=${packIds(ids)}`;
}

export function CatalogBoard({
  items,
  tree,
  total,
  filteredTotal,
  filter,
  brands,
  categories,
  canManage,
  subtitle,
  newItemForm,
}: {
  items: readonly BoardItem[];
  tree: readonly CategoryNode[];
  total: number;
  filteredTotal: number;
  filter: BoardFilterState;
  brands: readonly string[];
  categories: readonly string[];
  canManage: boolean;
  subtitle: string;
  newItemForm: ReactNode;
}) {
  const router = useRouter();
  const searchRef = useRef<HTMLInputElement>(null);
  const priceRef = useRef<HTMLInputElement>(null);
  const newDialog = useRef<HTMLDialogElement>(null);
  const moveDialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [percent, setPercent] = useState("8");
  const [roundTo, setRoundTo] = useState<RoundingStep>(0.05);

  // التحديد يخص الصفوف الظاهرة فقط: ما لم يعد ظاهراً بعد تغيير التصفية لا يدخل في أي إجراء
  const chosen = useMemo(() => items.filter((i) => selected.has(i.variantId)), [items, selected]);
  const chosenIds = chosen.map((i) => i.variantId);
  const allOn = items.length > 0 && chosen.length === items.length;

  // F2 أو «/» للبحث (وقارئ الباركود يكتب في البحث ثم Enter)، وEscape يلغي التحديد
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName);
      if (e.key === "F2" || (e.key === "/" && !typing)) {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      } else if (e.key === "Escape" && !typing && !document.querySelector("dialog[open]")) {
        setSelected(new Set());
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const toggleAll = () => setSelected(allOn ? new Set() : new Set(items.map((i) => i.variantId)));

  const pct = Number(percent.replace(",", "."));
  const pctValid = Number.isFinite(pct) && pct !== 0 && pct >= PERCENT_MIN && pct <= PERCENT_MAX;

  const priceForm = useFormAction(adjustPricesAction);
  const moveForm = useFormAction(moveToCategoryAction);
  // نجاح الحفظ أو النقل يُفرغ التحديد مرة واحدة لكل نتيجة (تعديل الحالة أثناء العرض، لا في effect)
  const doneAt = (st: typeof priceForm.state) => (st.status === "ok" ? st.at : 0);
  const lastDone = Math.max(doneAt(priceForm.state), doneAt(moveForm.state));
  const [clearedAt, setClearedAt] = useState(0);
  if (lastDone > clearedAt) {
    setClearedAt(lastDone);
    setSelected(new Set());
  }
  useEffect(() => {
    if (moveForm.state.status === "ok") moveDialog.current?.close();
  }, [moveForm.state]);

  const goPrices = () => {
    document.getElementById("prices")?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
    priceRef.current?.focus({ preventScroll: true });
  };

  const previewLabels = (chosen.length ? chosen : items).slice(0, 3);
  const activeCat = filter.category;
  const heard = filter.q ? chipsOf(understandQuery(filter.q).filter) : [];
  const categoryList = (
    <ul className="space-y-0.5">
      <li>
        <Link
          href={hrefFor(filter, { category: "" })}
          aria-current={!activeCat ? "page" : undefined}
          className={`flex items-center gap-2.5 rounded-xl px-2 py-1.5 text-sm ${!activeCat ? "bg-brand-500/10 font-semibold text-brand-600" : "text-ink-700 hover:bg-ink-900/[0.03]"}`}
        >
          <span className="flex size-7 items-center justify-center rounded-xl bg-ink-900/5 text-ink-600">
            <Icon name="folder" className="size-4" />
          </span>
          <span className="flex-1">كل الأصناف</span>
          <span className="ltr-value text-xs text-ink-400">{whole.format(total)}</span>
        </Link>
      </li>
      {tree.map((node, index) => {
        // الأكبر مفتوح افتراضياً (كما في الصالة: المطبخ أولاً)، وإلا المفتوح هو المختار
        const open = activeCat === node.name || activeCat.startsWith(`${node.name} › `) || (!activeCat && index === 0);
        const on = activeCat === node.name;
        return (
          <li key={node.name}>
            <Link
              href={hrefFor(filter, { category: on ? "" : node.name })}
              aria-current={on ? "page" : undefined}
              aria-expanded={node.children.length ? open : undefined}
              className={`flex items-center gap-2.5 rounded-xl px-2 py-1.5 text-sm transition-colors ${on ? "bg-brand-500/10 font-semibold text-brand-600" : "text-ink-800 hover:bg-ink-900/[0.03]"}`}
            >
              <CategoryTile name={node.name} size="sm" />
              <span className="min-w-0 flex-1 truncate font-medium">{node.name}</span>
              <span className="ltr-value text-xs text-ink-400">{whole.format(node.count)}</span>
            </Link>
            {open && node.children.length ? (
              <ul className="my-1 ms-5 space-y-0.5 border-s border-ink-900/10 ps-2">
                {node.children.map((c) => {
                  const childOn = activeCat === c.path;
                  return (
                    <li key={c.path}>
                      <Link
                        href={hrefFor(filter, { category: childOn ? node.name : c.path })}
                        aria-current={childOn ? "page" : undefined}
                        className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[13px] ${childOn ? "bg-brand-500/10 font-semibold text-brand-600" : "text-ink-600 hover:bg-ink-900/[0.03] hover:text-ink-900"}`}
                      >
                        <span className="truncate">{c.name}</span>
                        <span className="ltr-value text-[11px] text-ink-400">{whole.format(c.count)}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="hw-board space-y-5 pb-24">
      {/* ── الرأس: العنوان والملخص، البحث والإجراءات ── */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="ph-title text-2xl font-bold text-ink-900">الأصناف</h1>
          <p className="text-sm text-ink-500">{subtitle}</p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <LiveSearch
            q={filter.q}
            hrefFor={(q) => hrefFor(filter, { q })}
            label="ابحث في الأصناف"
            placeholder="الاسم أو الباركود، أو قله"
            inputRef={searchRef}
            className="w-full sm:w-80"
          />
          {canManage ? (
            <button type="button" onClick={goPrices} className={btn("secondary", "sm")}>
              <Icon name="percent" className="size-4" />
              تعديل الأسعار
            </button>
          ) : null}
          {canManage ? (
            <Link href="/catalog/import" className={btn("secondary", "sm")}>
              <Icon name="download" className="size-4" />
              استيراد من ملف
            </Link>
          ) : null}
          <Link href={labelsHref(chosenIds)} className={btn("secondary", "sm")}>
            <Icon name="printer" className="size-4" />
            طباعة ملصقات
          </Link>
          {canManage && newItemForm ? (
            <button type="button" onClick={() => newDialog.current?.showModal()} className={btn("primary", "sm")}>
              <Icon name="plus" className="size-4" />
              صنف جديد
            </button>
          ) : null}
        </div>
      </header>

      <div className="grid gap-5 lg:grid-cols-[13rem_minmax(0,1fr)] 2xl:grid-cols-[16.5rem_minmax(0,1fr)] [&>*]:min-w-0">
        {/* ── شجرة التصنيفات ── */}
        <details key={activeCat} className="group rounded-3xl bg-paper shadow-card ring-1 ring-ink-900/5 lg:hidden">
          <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 px-4 text-sm [&::-webkit-details-marker]:hidden">
            <Icon name="folder" className="size-4 text-ink-500" />
            <span className="min-w-0 flex-1 font-medium text-ink-900">{activeCat || "كل التصنيفات"}</span>
            <Icon name="chevron" className="size-4 text-ink-400 transition-transform group-open:rotate-180" />
          </summary>
          <nav aria-label="التصنيفات" className="px-3 pb-3">
            {categoryList}
          </nav>
        </details>
        <nav aria-label="التصنيفات" className="hidden self-start rounded-3xl bg-paper p-3 shadow-card ring-1 ring-ink-900/5 lg:sticky lg:top-20 lg:block">
          <p className="px-2 pb-2 pt-1 text-xs font-semibold text-ink-400">التصنيفات</p>
          {categoryList}
        </nav>

        <div className="space-y-5">
          {/* ── الجدول ── */}
          <section aria-label="قائمة الأصناف" className="overflow-hidden rounded-3xl bg-paper shadow-card ring-1 ring-ink-900/5">
            <div className="flex flex-wrap items-center gap-2 border-b border-ink-900/5 px-4 py-3">
              {activeCat ? (
                <Link href={hrefFor(filter, { category: "" })} className="inline-flex items-center gap-1.5 rounded-full bg-brand-500/10 px-3 py-1 text-xs font-medium text-brand-600 ring-1 ring-brand-500/20 hover:bg-brand-500/15">
                  <Icon name="folder" className="size-3.5" />
                  {activeCat}
                  <Icon name="x" className="size-3.5" />
                  <span className="sr-only">إزالة التصنيف</span>
                </Link>
              ) : null}
              <Link
                href={hrefFor(filter, { inStock: !filter.inStock })}
                aria-pressed={filter.inStock}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs ring-1 ${filter.inStock ? "bg-emerald-500/10 font-medium text-emerald-700 ring-emerald-500/25" : "text-ink-600 ring-ink-900/10 hover:ring-ink-900/20"}`}
              >
                <Icon name={filter.inStock ? "check" : "box"} className="size-3.5" />
                متوفر فقط
              </Link>
              {brands.length > 1 ? (
                <label className="relative inline-flex items-center">
                  <span className="sr-only">العلامة التجارية</span>
                  <select
                    value={filter.brand}
                    onChange={(e) => router.push(hrefFor(filter, { brand: e.target.value }))}
                    className="appearance-none rounded-full bg-transparent py-1 pe-7 ps-3 text-xs text-ink-700 ring-1 ring-ink-900/10 hover:ring-ink-900/20 focus:outline-none focus:ring-brand-500"
                  >
                    <option value="">كل العلامات</option>
                    {brands.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                  <Icon name="chevron" className="pointer-events-none absolute end-2 size-3.5 text-ink-400" />
                </label>
              ) : null}
              {filter.q ? (
                <Link href={hrefFor(filter, { q: "" })} className="inline-flex items-center gap-1.5 rounded-full bg-ink-900/5 px-3 py-1 text-xs text-ink-700 hover:bg-ink-900/10">
                  «{filter.q}»
                  <Icon name="x" className="size-3.5" />
                  <span className="sr-only">مسح البحث</span>
                </Link>
              ) : null}
              {heard.map((c) => (
                <span key={c.key} className="rounded-full bg-gold/15 px-3 py-1 text-xs font-medium text-gold-soft">
                  {c.label}
                </span>
              ))}
              <span className="ms-auto text-xs text-ink-400">
                عرض <span className="ltr-value">{whole.format(items.length)}</span> من <span className="ltr-value">{whole.format(filteredTotal)}</span>
              </span>
            </div>

            {items.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
                <span className="flex size-12 items-center justify-center rounded-2xl bg-ink-900/5 text-ink-500">
                  <Icon name="search" className="size-6" />
                </span>
                <p className="font-medium text-ink-800">{total === 0 ? "لا توجد أصناف بعد" : "لا أصناف تطابق هذه التصفية"}</p>
                <p className="text-sm text-ink-500">{total === 0 ? "أضف أول صنف من زر «صنف جديد»." : "جرّب تصنيفاً آخر أو امسح البحث."}</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm max-md:block md:min-w-[36rem]">
                  <thead className="max-md:block">
                    <tr className="text-start text-xs text-ink-400 max-md:flex max-md:items-center max-md:px-3 max-md:py-2 max-md:[&>th:not(:first-child)]:hidden">
                      <th className="py-2.5 ps-4 max-md:flex max-md:min-h-11 max-md:items-center max-md:gap-3 max-md:p-0! md:w-9">
                        <input
                          id="hw-all"
                          type="checkbox"
                          aria-label="تحديد كل الظاهر"
                          checked={allOn}
                          ref={(el) => {
                            if (el) el.indeterminate = chosen.length > 0 && !allOn;
                          }}
                          onChange={toggleAll}
                          className="size-4 accent-brand-500"
                        />
                        <label htmlFor="hw-all" className="font-normal md:hidden">
                          تحديد الكل
                        </label>
                      </th>
                      <th className="py-2.5 text-start font-medium">الصنف</th>
                      <th className="py-2.5 text-start font-medium">الباركود</th>
                      <th className="hidden py-2.5 text-start font-medium 2xl:table-cell">الوحدات</th>
                      <th className="py-2.5 text-end font-medium">الكمية</th>
                      <th className="py-2.5 text-end font-medium">سعر البيع</th>
                      <th className="py-2.5 pe-4 text-end font-medium">الحالة</th>
                    </tr>
                  </thead>
                  <tbody className="max-md:block">
                    {items.map((r) => {
                      const on = selected.has(r.variantId);
                      return (
                        <tr
                          key={r.variantId}
                          onClick={(e) => {
                            if (!(e.target instanceof HTMLElement) || !e.target.closest("a,button,input,label")) toggle(r.variantId);
                          }}
                          className={`cursor-pointer border-t border-ink-900/5 transition-colors max-md:grid max-md:grid-cols-[1.5rem_minmax(0,1fr)_auto] max-md:items-center max-md:gap-x-3 max-md:gap-y-2 max-md:px-3 max-md:py-3 max-md:[&>td]:p-0! ${on ? "bg-brand-500/[0.06]" : "hover:bg-ink-900/[0.02]"}`}
                        >
                          <td className="py-3 ps-4">
                            <input type="checkbox" checked={on} onChange={() => toggle(r.variantId)} aria-label={`تحديد ${r.name}`} className="size-4 accent-brand-500" />
                          </td>
                          <td className="py-3 max-md:col-span-2">
                            <Link href={`/catalog/${r.templateId}`} className="group flex items-center gap-3">
                              <CategoryTile name={r.child ?? r.parent} />
                              <span className="min-w-0">
                                <span className="block font-semibold leading-snug text-ink-900 group-hover:text-brand-600">{r.name}</span>
                                <span className="ltr-value block text-[11px] text-ink-400">{r.sku}</span>
                                <FactsLine line={r.facts.line} className="mt-0.5 block text-xs font-normal leading-snug text-ink-600" />
                              </span>
                              {r.isKit ? <span className="rounded-full bg-violet-500/10 px-2 py-0.5 text-[10px] font-medium text-violet-700">طقم</span> : null}
                              {r.trackSerial ? <span className="rounded-full bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-700">تسلسلي</span> : null}
                            </Link>
                          </td>
                          <td className="py-3 pe-2 max-md:hidden">
                            {r.svg ? (
                              // SVG مولّد على الخادم من مسارات فقط — انظر server/barcode-svg.ts
                              <div className="hw-barcode" aria-hidden="true" dangerouslySetInnerHTML={{ __html: r.svg }} />
                            ) : null}
                            <span className="ltr-value block font-mono text-[10px] tracking-wider text-ink-400">{r.barcode ?? r.sku}</span>
                          </td>
                          <td className="hidden 2xl:table-cell py-3">
                            <span className="flex min-w-[7.5rem] flex-wrap gap-1">
                              <span className="whitespace-nowrap rounded-md bg-ink-900/[0.05] px-1.5 py-0.5 text-[11px] text-ink-700">{r.unitLabel}</span>
                              {r.uoms.map((u) => (
                                <span key={u.label} className="whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] text-ink-600 ring-1 ring-ink-900/10">
                                  {u.label} <span className="ltr-value">{whole.format(u.factor)}</span>
                                </span>
                              ))}
                            </span>
                          </td>
                          <td className={`py-3 text-end font-bold max-md:order-2 max-md:col-start-2 max-md:text-start ${r.onHand <= 0 ? "text-rose-600" : "text-ink-900"}`}>
                            <span className="me-1.5 text-xs font-normal text-ink-500 md:hidden">الكمية</span>
                            <span className="ltr-value">{whole.format(r.onHand)}</span>
                            {r.status !== "in" ? <span className={`ms-2 rounded-full px-2 py-0.5 text-[11px] font-medium md:hidden ${STATUS[r.status]}`}>{STOCK_STATUS_LABELS[r.status]}</span> : null}
                          </td>
                          <td className="py-3 text-end max-md:order-3">
                            <span className="inline-flex items-baseline gap-1.5">
                              {r.previousPrice !== null ? <span className="ltr-value text-xs text-ink-400 line-through">{price.format(r.previousPrice)}</span> : null}
                              <span className={`ltr-value font-bold ${r.previousPrice !== null ? (r.price > r.previousPrice ? "text-emerald-700" : "text-rose-700") : "text-ink-900"}`}>
                                {price.format(r.price)}
                              </span>
                            </span>
                            {r.priceUsd !== null ? <span className="ltr-value block text-[11px] text-gold">${r.priceUsd}</span> : null}
                          </td>
                          <td className="py-3 pe-4 text-end max-md:order-1 max-md:col-start-2 max-md:hidden">
                            <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-medium ${STATUS[r.status]}`}>
                              <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                              {STOCK_STATUS_LABELS[r.status]}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {filteredTotal > items.length ? (
              <div className="border-t border-ink-900/5 px-4 py-3 text-center">
                <Link href={`${hrefFor(filter, {})}${hrefFor(filter, {}).includes("?") ? "&" : "?"}all=1`} className="text-sm font-medium text-brand-600 hover:underline">
                  عرض الكل: {count(filteredTotal, "item")}
                </Link>
              </div>
            ) : null}
          </section>

          <div className="grid gap-5 xl:grid-cols-2">
            {/* ── معاينة ملصقات الباركود ── */}
            <section aria-labelledby="labels-preview" className="rounded-3xl bg-paper p-5 shadow-card ring-1 ring-ink-900/5">
              <div className="mb-4 flex items-center justify-between gap-2">
                <h2 id="labels-preview" className="font-bold text-ink-900">
                  معاينة ملصقات الباركود
                </h2>
                <span className="flex items-center gap-2 text-xs text-ink-400">
                  ورق 40×25 مم
                  <span className="rounded-full bg-brand-500/10 px-2 py-0.5 font-medium text-brand-600">
                    {chosen.length ? count(chosen.length, "label") : "مثال"}
                  </span>
                </span>
              </div>
              {previewLabels.length ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {previewLabels.map((r) => (
                    <figure key={r.variantId} className="flex flex-col items-center gap-1 label-paper rounded-xl border border-dashed border-ink-900/15 bg-paper px-2 py-2.5 text-center">
                      <figcaption className="line-clamp-2 min-h-[2.2em] text-[11px] font-semibold leading-tight text-ink-900">{r.name}</figcaption>
                      {r.svg ? <div className="hw-label-code" aria-hidden="true" dangerouslySetInnerHTML={{ __html: r.svg }} /> : null}
                      <span className="ltr-value font-mono text-[9px] tracking-wider text-ink-500">{r.barcode ?? r.sku}</span>
                      <span className="ltr-value text-sm font-bold text-ink-900">{price.format(r.price)}</span>
                    </figure>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-ink-500">لا أصناف للمعاينة.</p>
              )}
              <Link href={labelsHref(chosenIds)} className={`${btn("secondary", "sm")} mt-4 w-full`}>
                <Icon name="printer" className="size-4" />
                {chosen.length ? `طباعة ${count(chosen.length, "label")}` : "اختيار الأصناف والطباعة"}
              </Link>
            </section>

            {/* ── تعديل الأسعار جماعياً ── */}
            <section id="prices" aria-labelledby="prices-title" className="scroll-mt-24 rounded-3xl bg-paper p-5 shadow-card ring-1 ring-ink-900/5">
              <div className="mb-4 flex items-center justify-between gap-2">
                <h2 id="prices-title" className="font-bold text-ink-900">
                  تعديل الأسعار جماعياً
                </h2>
                <span className="text-xs text-ink-400">معاينة قبل الحفظ</span>
              </div>
              {canManage ? (
                <form onSubmit={priceForm.onSubmit} className="space-y-3">
                  {chosenIds.map((id) => (
                    <input key={id} type="hidden" name="variantId" value={id} />
                  ))}
                  <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-canvas px-3 py-2.5 text-sm text-ink-700">
                    <Icon name="percent" className="size-4 text-brand-600" />
                    <span>تعديل سعر الأصناف المحددة بنسبة</span>
                    <input
                      ref={priceRef}
                      name="percent"
                      inputMode="decimal"
                      value={percent}
                      onChange={(e) => setPercent(e.target.value)}
                      aria-label="النسبة المئوية (سالبة للخصم)"
                      className="ltr-value w-16 rounded-lg border border-ink-900/10 bg-paper px-2 py-1 text-center font-bold text-brand-600 focus:border-brand-500 focus:outline-none"
                    />
                    <span>% مع التقريب لأقرب</span>
                    <select
                      name="roundTo"
                      value={String(roundTo)}
                      onChange={(e) => setRoundTo(Number(e.target.value) as RoundingStep)}
                      aria-label="خطوة التقريب"
                      className="ltr-value rounded-lg border border-ink-900/10 bg-paper px-2 py-1 font-bold text-brand-600 focus:border-brand-500 focus:outline-none"
                    >
                      {ROUNDING_STEPS.map((s) => (
                        <option key={s} value={s}>
                          {price.format(s)}
                        </option>
                      ))}
                    </select>
                  </div>
                  {chosen.length === 0 ? (
                    <p className="rounded-xl bg-ink-900/[0.03] px-3 py-3 text-sm text-ink-500">حدّد أصنافاً من الجدول لترى أسعارها الجديدة هنا قبل الحفظ.</p>
                  ) : (
                    <ul className="max-h-48 space-y-1.5 overflow-y-auto text-sm">
                      {chosen.map((r) => {
                        const next = pctValid ? adjustedPrice(r.price, pct, roundTo) : r.price;
                        return (
                          <li key={r.variantId} className="flex items-center justify-between gap-3">
                            <span className="min-w-0 truncate text-ink-700">{r.name}</span>
                            <span className="flex shrink-0 items-baseline gap-2">
                              <span className="ltr-value text-xs text-ink-400 line-through">{price.format(r.price)}</span>
                              <span className={`ltr-value font-bold ${next >= r.price ? "text-emerald-700" : "text-rose-700"}`}>{price.format(next)}</span>
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <FormStatus state={priceForm.state} pending={priceForm.pending} />
                  {chosen.length > 0 && pctValid ? (
                    <SubmitButton pending={priceForm.pending} pendingLabel="جارٍ تعديل الأسعار…">
                      حفظ الأسعار الجديدة ({chosen.length})
                    </SubmitButton>
                  ) : null}
                  {!pctValid ? <p className="text-xs text-rose-700">النسبة بين {PERCENT_MIN}% و{PERCENT_MAX}%، ولا تساوي صفراً.</p> : null}
                </form>
              ) : (
                <p className="text-sm text-ink-500">تعديل الأسعار للمدير والمالك. كل تغيير سعر يُسجَّل في سجل الأسعار.</p>
              )}
            </section>
          </div>
        </div>
      </div>

      {/* ── شريط الإجراءات العائم ── */}
      {chosen.length > 0 ? (
        <div className="hw-bulkbar fixed inset-x-0 bottom-20 z-30 flex justify-center px-3 lg:bottom-6" role="toolbar" aria-label="إجراءات الأصناف المحددة">
          <div className="flex max-w-full flex-wrap items-center justify-center gap-1.5 rounded-2xl bg-night p-1.5 text-sm text-white shadow-lift ring-1 ring-white/10">
            <span className="flex items-center gap-2 px-2">
              <span className="ltr-value flex size-7 items-center justify-center rounded-lg bg-brand-500 font-bold">{chosen.length}</span>
              <span className="whitespace-nowrap text-white/80">محدد</span>
            </span>
            {canManage ? (
              <>
                <button type="button" onClick={goPrices} className="flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2 ring-1 ring-white/10 hover:bg-white/10">
                  <Icon name="percent" className="size-4" />
                  {pctValid && pct > 0 ? `رفع السعر ${pct}%` : pctValid ? `خفض السعر ${Math.abs(pct)}%` : "تعديل السعر"}
                </button>
                <button type="button" onClick={() => moveDialog.current?.showModal()} className="flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2 ring-1 ring-white/10 hover:bg-white/10">
                  <Icon name="arrow" className="size-4" />
                  نقل لتصنيف آخر
                </button>
              </>
            ) : null}
            <Link href={labelsHref(chosenIds)} className="flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-brand-400 px-3.5 py-2 font-semibold text-night hover:bg-brand-300">
              <Icon name="printer" className="size-4" />
              طباعة الملصقات
            </Link>
            <button type="button" onClick={() => setSelected(new Set())} aria-label="إلغاء التحديد" className="rounded-xl p-2 text-white/70 hover:bg-white/10 hover:text-white">
              <Icon name="x" className="size-4" />
            </button>
          </div>
        </div>
      ) : null}

      {/* ── نافذة صنف جديد ── */}
      {canManage && newItemForm ? (
        <dialog ref={newDialog} className="hw-dialog m-auto w-[min(34rem,calc(100vw-2rem))] rounded-3xl bg-paper p-0 shadow-lift backdrop:bg-black/50" aria-labelledby="new-item-title">
          <div className="flex items-center justify-between border-b border-ink-900/5 px-5 py-4">
            <h2 id="new-item-title" className="font-bold text-ink-900">
              صنف جديد
            </h2>
            <button type="button" onClick={() => newDialog.current?.close()} aria-label="إغلاق" className="rounded-lg p-1.5 text-ink-500 hover:bg-ink-900/5">
              <Icon name="x" className="size-4" />
            </button>
          </div>
          <div className="max-h-[75vh] overflow-y-auto p-5">
            <p className="mb-4 text-sm text-ink-500">
              اكتب التصنيف بمستويين مثل «المطبخ / أدوات التقطيع». بعد الإنشاء تضيف ألوانه وسعاته وباركوداته ووحداته.
            </p>
            {newItemForm}
          </div>
        </dialog>
      ) : null}

      {/* ── نافذة النقل لتصنيف آخر ── */}
      {canManage ? (
        <dialog ref={moveDialog} className="hw-dialog m-auto w-[min(28rem,calc(100vw-2rem))] rounded-3xl bg-paper p-0 shadow-lift backdrop:bg-black/50" aria-labelledby="move-title">
          <form onSubmit={moveForm.onSubmit} className="space-y-4 p-5">
            <div className="flex items-center justify-between">
              <h2 id="move-title" className="font-bold text-ink-900">
                نقل {count(chosen.length, "item")} لتصنيف آخر
              </h2>
              <button type="button" onClick={() => moveDialog.current?.close()} aria-label="إغلاق" className="rounded-lg p-1.5 text-ink-500 hover:bg-ink-900/5">
                <Icon name="x" className="size-4" />
              </button>
            </div>
            {chosenIds.map((id) => (
              <input key={id} type="hidden" name="variantId" value={id} />
            ))}
            <label className="block space-y-1.5 text-sm">
              <span className="font-medium text-ink-800">التصنيف الجديد</span>
              <input name="category" list="hw-categories" required maxLength={120} placeholder="المطبخ / أدوات التقطيع" className={inputClass} />
              <datalist id="hw-categories">
                {categories.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
              <span className="block text-xs text-ink-500">التصنيف صفة المنتج: تنتقل كل ألوانه وسعاته معه.</span>
            </label>
            <FormStatus state={moveForm.state} pending={moveForm.pending} />
            <SubmitButton pending={moveForm.pending} pendingLabel="جارٍ النقل…">
              نقل
            </SubmitButton>
          </form>
        </dialog>
      ) : null}
    </div>
  );
}
