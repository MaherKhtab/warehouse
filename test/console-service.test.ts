// غرفة التحكم على قاعدتين حقيقيتين (المستودع ومنزلي): المعاينة لا تغيّر، والتنفيذ لا يقبل إلا ما عُرض،
// وأمر زبون لا يصل إلى غيره، والميزة المؤقتة تُقفل وحدها، والتراجع يرجع خطوة خطوة.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EDITIONS } from "../src/core/editions";
import { featureDefault } from "../src/core/customization-snapshot";
import { withTenant } from "../src/core/db/tenant-context";
import { createProductTemplate } from "../src/core/services/catalog";
import {
  attention, customerThread, listCustomers, listRequests, previewCommand, recordRequest, refOf, requestTopic, runCommand, setRequestStatus, sweepExpiredFeatures,
  type ConsoleContext, type ConsoleSite, type DoneReply, type DoubtReply, type PlanReply,
} from "../src/core/services/console";
import { adminStartDraft, getTenantCustomization } from "../src/core/services/customization";
import { adminSaveTemplate } from "../src/core/services/customization-templates";
import { adminSetFeature, getEnabledFeatures } from "../src/core/services/features";
import { createTenant } from "../src/core/services/tenants";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";
import { toolTemplate } from "./helpers/fixtures";

let wh: TestDb;
let hw: TestDb;
let sites: ConsoleSite[];
const actor = { email: "owner@platform.test" };
const ids: Record<string, string> = {};

const ref = (name: string) => refOf(name.startsWith("h") ? "homeware" : "warehouse", ids[name] as string);
const on = async (name: string, feature: string) => (await getEnabledFeatures(name.startsWith("h") ? hw.app : wh.app, ids[name] as string)).has(feature as never);

// الموقع المفتوح في الغرفة هو المستودع ما لم تذكر الجملة غيره
const AT = { site: "warehouse" as const };
const ask = (text: string) => previewCommand(sites, text, AT);

async function plan(text: string, ctx: ConsoleContext = AT): Promise<PlanReply> {
  const r = await previewCommand(sites, text, ctx);
  if (r.kind !== "plan") throw new Error(`expected a plan, got ${r.kind}: ${JSON.stringify(r)}`);
  return r;
}
async function run(text: string, ctx: ConsoleContext = AT): Promise<DoneReply> {
  const p = await plan(text, ctx);
  const r = await runCommand(sites, text, p.token, ctx, actor);
  if (r.kind !== "done") throw new Error(`expected done, got ${r.kind}: ${JSON.stringify(r)}`);
  return r;
}

beforeAll(async () => {
  wh = await createTestDb();
  hw = await createTestDb();
  sites = [
    { id: "warehouse", edition: EDITIONS.warehouse, admin: wh.owner },
    { id: "homeware", edition: EDITIONS.homeware, admin: hw.owner },
  ];
  for (const [key, name] of [["w1", "ألبسة الربيع"], ["w2", "عالم الكهرباء"], ["w3", "بيت الخشب"], ["w4", "مستودع الفرات"]] as const) {
    ids[key] = (await createTenant(wh.app, { slug: `c-${key}`, name, sectors: ["clothes", "tools"] })).id;
  }
  ids.h1 = (await createTenant(hw.app, { slug: "c-h1", name: "دار النحاس", sectors: ["homeware"] })).id;
}, 90_000);
afterAll(async () => {
  await wh.close();
  await hw.close();
});

describe("customer numbers", () => {
  it("numbers stores by creation and never reuses a number", async () => {
    const extra = await createTenant(wh.app, { slug: "c-gone", name: "سيُحذف", sectors: ["tools"] });
    // المتجر لا يُحذف في العمل العادي (قيوده للإلحاق فقط)؛ نتجاوز الحماية هنا لنثبت أن رقمه لا يعود لغيره
    await wh.pg.exec(`SET session_replication_role = replica; DELETE FROM tenants WHERE id = '${extra.id}'; SET session_replication_role = DEFAULT;`);
    ids.w6 = (await createTenant(wh.app, { slug: "c-w6", name: "متجر السنابل", sectors: ["tools"] })).id;
    const { customers } = await listCustomers([sites[0]!]);
    expect(customers.map((c) => [c.no, c.name])).toEqual([[1, "ألبسة الربيع"], [2, "عالم الكهرباء"], [3, "بيت الخشب"], [4, "مستودع الفرات"], [6, "متجر السنابل"]]);
  });

  it("does not let anything choose its own number", async () => {
    await expect(wh.pg.query("UPDATE tenants SET customer_no = 99 WHERE id = $1", [ids.w1])).rejects.toThrow(/GENERATED ALWAYS|can only be updated to DEFAULT/i);
  });
});

describe("preview then run", () => {
  it("shows what will change without changing anything", async () => {
    const p = await plan("زبون رقم 1 ضيف المحاسبة واحذف الشحن");
    expect(p.customers).toHaveLength(1);
    expect(p.customers[0]).toMatchObject({ no: 1, name: "ألبسة الربيع", dial: { on: ["accounting"], off: ["shipping"] } });
    expect(p.customers[0]!.items.map((i) => [i.tone, i.title])).toEqual([["add", "المحاسبة"], ["remove", "الشحن وشركات النقل"]]);
    expect(p.title).toBe("سأضيف «المحاسبة» وأقفل «الشحن وشركات النقل» عند ألبسة الربيع");
    expect(await on("w1", "accounting")).toBe(false);
    expect(await on("w1", "shipping")).toBe(true);
  });

  it("runs exactly what was shown, for that customer only, and keeps the sentence in its thread", async () => {
    const done = await run("زبون رقم 1 ضيف المحاسبة واحذف الشحن");
    expect(done.failed).toEqual([]);
    expect(done.customers[0]!.message).toContain("فُعّلت «المحاسبة»");
    expect(done.customers[0]!.whatsapp?.text).toContain("• فُعّلت ميزة «المحاسبة»");
    expect([await on("w1", "accounting"), await on("w1", "shipping")]).toEqual([true, false]);
    for (const other of ["w2", "w3", "w4", "h1"]) expect([other, await on(other, "accounting"), await on(other, "shipping")]).toEqual([other, false, true]);
    const thread = await customerThread(sites, ref("w1"));
    expect(thread.at(-1)).toMatchObject({ said: "زبون رقم 1 ضيف المحاسبة واحذف الشحن", kind: "command", latest: true });
    expect(await customerThread(sites, ref("w2"))).toEqual([]);
  });

  it("writes a customer's settings, subscription and log together, or nothing at all", async () => {
    // القرص يمتلئ عند آخر سطر (السجل): لا يبقى نصف الأمر منفّذاً
    const failing: ConsoleSite = {
      ...sites[0]!,
      admin: { transaction: (fn) => wh.owner.transaction((tx) => fn({ query: (sql, params) => (sql.startsWith("INSERT INTO customer_log") ? Promise.reject(new Error("disk full")) : tx.query(sql, params)) })) },
    };
    const both = [failing, sites[1]!];
    const text = "زبون 4 اقفل الجرد وجدّد اشتراكه";
    const p = await previewCommand(both, text, AT);
    expect(p).toMatchObject({ kind: "plan", customers: [{ no: 4, items: [{ tone: "remove" }, { tone: "billing" }] }] });
    const r = await runCommand(both, text, (p as PlanReply).token, AT, actor);
    expect(r).toMatchObject({ kind: "done", customers: [], failed: [{ no: 4, message: "تعذر التنفيذ" }] });
    expect(await on("w4", "cycle_counts")).toBe(true);
    const { rows } = await wh.pg.query<{ plan: string }>("SELECT plan FROM tenants WHERE id = $1", [ids.w4]);
    expect(rows).toEqual([{ plan: "trial" }]);
    expect(await customerThread(sites, ref("w4"))).toEqual([]);
  });

  it("points to the lines it wrote in the customer's thread", async () => {
    const done = await run("زبون 6 اقفل الأطقم وسجّل واتساب 0985 414 993");
    const thread = await customerThread(sites, ref("w6"));
    expect(done.customers[0]!.entryIds).toHaveLength(2);
    expect([...done.customers[0]!.entryIds].sort()).toEqual(thread.map((e) => e.id).sort());
    expect(done.customers[0]!.whatsapp).toMatchObject({ hasNumber: true });
    expect(done.customers[0]!.whatsapp!.href).toContain("963985414993");
  });

  it("refuses a stale plan: the customer changed after the preview", async () => {
    const text = "ضيف الشحن لزبون 1";
    const p = await plan(text);
    await adminSetFeature(wh.owner, ids.w1!, "voice", false, actor);
    const r = await runCommand(sites, text, p.token, AT, actor);
    expect(r).toMatchObject({ kind: "plan", changed: true });
    expect(await on("w1", "shipping")).toBe(false);
    // الموافقة على الخطة الجديدة تعمل
    expect((await runCommand(sites, text, (r as PlanReply).token, AT, actor)).kind).toBe("done");
    expect(await on("w1", "shipping")).toBe(true);
  });

  it("says when it is already so, and why something is refused", async () => {
    expect(await ask("ضيف المحاسبة لزبون 1")).toMatchObject({ kind: "nothing", lines: ["«المحاسبة» مفعّلة عنده أصلاً"] });
    const r = await ask("أخفِ السعر الأساسي عند زبون 1");
    expect(r.kind).toBe("nothing");
    expect((r as { lines: string[] }).lines[0]).toContain("خانة محاسبية");
    expect(await ask("ضيف الموجات لزبون 1 في منزلي")).toMatchObject({ kind: "nothing", lines: ["ميزة «الموجات والدفعات والمناطق» ليست ضمن «منزلي»"] });
  });

  it("works on several customers, each in its own transaction, and needs a click", async () => {
    const p = await plan("احذف برج المراقبة من زبون 2 و3");
    expect(p).toMatchObject({ mustClick: true, title: "تغييرات عند زبونين" });
    const done = await run("احذف برج المراقبة من زبون 2 و3");
    expect(done.customers.map((c) => c.no)).toEqual([2, 3]);
    expect([await on("w2", "control_tower"), await on("w3", "control_tower"), await on("w4", "control_tower")]).toEqual([false, false, true]);
  });

  it("asks which site when the number exists in both and none is open", async () => {
    const r = await previewCommand(sites, "ضيف الشحن لزبون 1");
    expect(r).toMatchObject({ kind: "doubt", doubts: [{ kind: "which_customer", blocking: true }] });
    expect((r as DoubtReply).doubts[0]!.fixes.map((f) => f.label)).toEqual(["ألبسة الربيع (موقع المستودع)", "دار النحاس (منزلي)"]);
  });

  it("keeps the sites apart: customer 1 of homeware is not customer 1 of the warehouse", async () => {
    await run("شيل الجرد من زبون 1 في منزلي");
    expect([await on("h1", "cycle_counts"), await on("w1", "cycle_counts")]).toEqual([false, true]);
  });
});

describe("fields by voice", () => {
  it("renames, hides and requires fields, and warns with the customer's own record count", async () => {
    await createProductTemplate(wh.app, ids.w4!, toolTemplate);
    const p = await plan("زبون 4 سمّي الفئة القسم وخلي الماركة إلزامية");
    expect(p.mustClick).toBe(true);
    expect(p.customers[0]!.warnings[0]).toContain("ولدى العميل 1 صنفاً بلا قيمة");
    await run("زبون 4 سمّي الفئة القسم وخلي الماركة إلزامية");
    const c = await getTenantCustomization(wh.app, ids.w4!);
    expect(c.settings.map((s) => [s.fieldKey, s.label, s.required])).toEqual(expect.arrayContaining([["core:category", "القسم", null], ["core:brand", null, true]]));
    // الاسم الجديد يُفهم بعد ذلك، عند هذا الزبون
    expect((await plan("أخفِ القسم عند زبون 4")).customers[0]!.items[0]!.title).toContain("إخفاء «الفئة»");
    expect((await getTenantCustomization(wh.app, ids.w3!)).settings).toEqual([]);
  });

  it("creates a custom field with a generated key", async () => {
    await run("زبون 4 ضيف خانة رقم الهيكل نص");
    expect((await getTenantCustomization(wh.app, ids.w4!)).customFields).toEqual([expect.objectContaining({ key: "rqm_hykl", label: "رقم الهيكل", type: "text", form: "template", active: true })]);
  });
});

describe("undo", () => {
  it("steps back one change at a time instead of toggling", async () => {
    await run("اقفل التقارير عند زبون 3");
    await run("اقفل التصدير عند زبون 3");
    expect([await on("w3", "analytics"), await on("w3", "export")]).toEqual([false, false]);
    expect((await plan("تراجع عن آخر تغيير عند زبون 3")).mustClick).toBe(true);
    await run("تراجع عن آخر تغيير عند زبون 3");
    expect([await on("w3", "analytics"), await on("w3", "export")]).toEqual([false, true]);
    await run("تراجع عن آخر تغيير عند زبون 3");
    expect([await on("w3", "analytics"), await on("w3", "export")]).toEqual([true, true]);
  });
});

describe("timed features", () => {
  it("gives a feature for two weeks, then it locks itself everywhere and is logged once", async () => {
    await run("اقفل الحجوزات عند زبون 2");
    const p = await plan("أعطِ زبون 2 المحاسبة والحجوزات أسبوعين");
    expect(p.customers[0]!.items.every((i) => i.title.includes("حتى"))).toBe(true);
    await run("أعطِ زبون 2 المحاسبة والحجوزات أسبوعين");
    expect([await on("w2", "accounting"), await on("w2", "reservations")]).toEqual([true, true]);
    const enforced = () => withTenant(wh.app, ids.w2!, async (tx) => (await tx.query<{ ok: boolean }>("SELECT app.feature_enabled('reservations') AS ok")).rows[0]!.ok);
    expect(await enforced()).toBe(true);
    // يمر الموعد
    await wh.pg.query("UPDATE tenant_features SET expires_at = now() - interval '1 minute' WHERE tenant_id = $1 AND expires_at IS NOT NULL", [ids.w2]);
    expect([await on("w2", "accounting"), await on("w2", "reservations"), await enforced()]).toEqual([false, false, false]);
    expect(await sweepExpiredFeatures(sites[0]!)).toBe(2);
    expect(await sweepExpiredFeatures(sites[0]!)).toBe(0);
    const last = (await customerThread(sites, ref("w2"))).at(-1)!;
    expect(last.kind).toBe("expiry");
    expect(last.details).toEqual(expect.arrayContaining(["قفل ميزة «المحاسبة»", "قفل ميزة «الحجوزات والمتاح للبيع»"]));
    expect([await on("w2", "accounting"), await on("w2", "reservations")]).toEqual([false, false]);
  });

  it("turns a timed feature permanent when added again", async () => {
    await run("أعطِ زبون 2 المحاسبة 3 أيام");
    expect((await attention(sites, (await listCustomers(sites)).customers)).find((a) => a.title.includes("المحاسبة"))).toMatchObject({ no: 2, action: "اجعلها دائمة" });
    await run("ضيف المحاسبة لزبون 2");
    const { rows } = await wh.pg.query<{ expires_at: string | null }>("SELECT expires_at FROM tenant_features WHERE tenant_id = $1 AND feature = 'accounting'", [ids.w2]);
    expect(rows).toEqual([{ expires_at: null }]);
  });
});

describe("billing by voice", () => {
  const tenant = async (key: string) =>
    (await wh.pg.query<{ plan: string; subscription_status: string; trial_ends_at: Date | null; license_expires_at: Date }>("SELECT plan, subscription_status, trial_ends_at, license_expires_at FROM tenants WHERE id = $1", [ids[key]])).rows[0]!;

  it("extends a trial by the spoken period, after a click, and logs it", async () => {
    const before = await tenant("w3");
    const p = await plan("مدّد تجربة زبون 3 أسبوع");
    expect(p).toMatchObject({ mustClick: true });
    await run("مدّد تجربة زبون 3 أسبوع");
    const after = await tenant("w3");
    expect(Math.round((after.trial_ends_at!.getTime() - before.trial_ends_at!.getTime()) / 86_400_000)).toBe(7);
    expect((await customerThread(sites, ref("w3"))).at(-1)).toMatchObject({ kind: "billing", said: "مدّد تجربة زبون 3 أسبوع" });
  });

  it("extending a subscriber extends the license and never sends him back to trial", async () => {
    await run("جدّد اشتراك زبون 3");
    const before = await tenant("w3");
    expect(before).toMatchObject({ plan: "pro", subscription_status: "active" });
    await run("مدّد زبون 3 أسبوعين");
    const after = await tenant("w3");
    expect(after.plan).toBe("pro");
    expect(Math.round((after.license_expires_at.getTime() - before.license_expires_at.getTime()) / 86_400_000)).toBe(14);
  });

  it("suspends and reactivates", async () => {
    await run("وقف زبون 3");
    expect((await tenant("w3")).subscription_status).toBe("suspended");
    expect(await ask("مدّد زبون 3 أسبوع")).toMatchObject({ kind: "nothing" });
    await run("جدّد زبون 3");
    expect((await tenant("w3")).subscription_status).toBe("active");
  });
});

describe("drafts, templates, copies", () => {
  it("adds to an open draft instead of reaching the customer", async () => {
    await adminStartDraft(wh.owner, ids.w4!, actor);
    const p = await plan("اقفل الشحن عند زبون 4");
    expect(p.customers[0]!.toDraft).toBe(true);
    const done = await run("اقفل الشحن عند زبون 4");
    expect(done.customers[0]).toMatchObject({ toDraft: true, whatsapp: null });
    expect(await on("w4", "shipping")).toBe(true);
    await wh.pg.query("DELETE FROM tenant_customization_drafts WHERE tenant_id = $1", [ids.w4]);
  });

  it("copies settings between customers without temporary grants, and applies a template by name", async () => {
    await run("خلي زبون 6 مثل زبون 4");
    expect((await getTenantCustomization(wh.app, ids.w6!)).customFields.map((f) => f.key)).toEqual(["rqm_hykl"]);
    await adminSaveTemplate(wh.owner, { tenantId: ids.w1!, name: "متجر ألبسة" }, actor);
    const p = await plan("طبّق قالب متجر ألبسة على زبون 6");
    expect(p.mustClick).toBe(true);
    await run("طبّق قالب متجر ألبسة على زبون 6");
    expect(await on("w6", "accounting")).toBe(true);
  });
});

describe("questions", () => {
  it("answers who has a feature across the sites", async () => {
    const r = await ask("مين عنده المحاسبة؟");
    expect(r).toMatchObject({ kind: "answer" });
    expect((r as { rows: { no: number; siteName: string }[] }).rows.map((x) => [x.no, x.siteName])).toEqual([[1, "المستودع"], [2, "المستودع"], [6, "المستودع"]]);
  });

  it("describes a customer, counts them, and compares two", async () => {
    const s = await ask("شو عند زبون 1 في منزلي؟");
    expect((s as { title: string }).title).toMatch(/^دار النحاس: \d+ ميزة من \d+$/);
    expect(await ask("كم زبون عندي")).toMatchObject({ title: "عندك 6 زبائن" });
    const d = await ask("شو الفرق بين زبون 1 وزبون 3");
    expect((d as { lines: string[] }).lines[0]).toContain("المحاسبة");
  });
});

describe("requests log", () => {
  it("records a feature that does not exist, once per customer, and groups it across sites", async () => {
    const r = await ask("ضيف ميزة التوصيل المنزلي لزبون 1");
    expect(r.kind).toBe("doubt");
    const wish = (r as { doubts: { request?: { title: string; refs: string[] } }[] }).doubts.find((d) => d.request)!.request!;
    expect(wish).toEqual({ title: "التوصيل المنزلي", refs: [ref("w1")] });
    expect(await recordRequest(sites, wish.refs, wish.title, "ضيف ميزة التوصيل المنزلي لزبون 1", actor)).toBe(1);
    expect(await recordRequest(sites, wish.refs, "ميزة التوصيل المنزلي", null, actor)).toBe(0);
    expect(await recordRequest(sites, [ref("w2"), ref("h1")], "التوصيل المنزلي", null, actor)).toBe(2);
    const topics = await listRequests(sites);
    expect(topics[0]).toMatchObject({ title: "التوصيل المنزلي", open: 3 });
    expect((await customerThread(sites, ref("w1"))).at(-1)).toMatchObject({ kind: "request", text: "طلب ميزة: التوصيل المنزلي" });
    await setRequestStatus(sites, requestTopic("التوصيل المنزلي"), "done");
    expect((await listRequests(sites))[0]).toMatchObject({ open: 0 });
  });
});

describe("isolation", () => {
  it("keeps console tables away from store users", async () => {
    for (const t of ["customer_requests", "customer_log", "customer_contacts"]) {
      await expect(withTenant(wh.app, ids.w1!, (tx) => tx.query(`SELECT * FROM ${t}`))).rejects.toThrow(/permission denied/);
    }
  });

  it("lets a store see only its own effective features", async () => {
    const { rows } = await withTenant(wh.app, ids.w3!, (tx) => tx.query<{ tenant_id: string }>("SELECT DISTINCT tenant_id FROM tenant_features_now"));
    expect(rows.every((r) => r.tenant_id === ids.w3)).toBe(true);
  });

  it("keeps the thread append-only", async () => {
    await expect(wh.pg.query("UPDATE customer_log SET summary = 'x'")).rejects.toThrow(/append-only/);
  });

  it("survives a site whose database is unreachable", async () => {
    const broken: ConsoleSite = { id: "accounting", edition: EDITIONS.accounting, admin: { transaction: () => Promise.reject(new Error("ECONNREFUSED")) } as never };
    const r = await listCustomers([...sites, broken]);
    expect(r.customers).toHaveLength(6);
    expect(r.sites.at(-1)).toMatchObject({ id: "accounting", error: "تعذر الاتصال بقاعدته الآن" });
  });
});

it("treats accounting as on by default only in the accounting site", () => {
  expect([featureDefault("accounting", EDITIONS.warehouse), featureDefault("accounting", EDITIONS.accounting), featureDefault("shipping", EDITIONS.warehouse)]).toEqual([false, true, true]);
});

describe("three sections on one database", () => {
  it("shows each store once, under its own section and features, and keeps commands inside it", async () => {
    const db = await createTestDb();
    const user = await createTestUser(db, "owner");
    const make = (slug: string, name: string, sector: "tools" | "homeware", section?: string) => createTenant(db.app, { slug, name, sectors: [sector], section, ownerUserId: user.id });
    const ids3 = [(await make("s-1", "مستودع قديم", "tools")).id, (await make("s-2", "بيت قديم", "homeware")).id, (await make("s-3", "دكان محاسبة", "tools", "accounting")).id];
    const shared: ConsoleSite[] = (["warehouse", "homeware", "accounting"] as const).map((id) => ({ id, edition: EDITIONS[id], admin: db.owner, shared: true }));
    const { customers } = await listCustomers(shared);
    expect(customers.map((c) => [c.no, c.site])).toEqual([[1, "warehouse"], [2, "homeware"], [3, "accounting"]]);
    // الأرقام لا تتكرر بين الأقسام: لا سؤال «أي موقع؟»
    const p = await previewCommand(shared, "ضيف المحاسبة لزبون 1 واقفل الجرد عند زبون 2");
    expect(p).toMatchObject({ kind: "plan", customers: [{ no: 1, siteName: "المستودع" }, { no: 2, siteName: "منزلي" }] });
    expect(await previewCommand(shared, "ضيف المحاسبة لزبون 3")).toMatchObject({ kind: "nothing" }); // مفتوحة أصلاً في المحاسبة
    await recordRequest(shared, [refOf("accounting", ids3[2]!)], "طابعة", null);
    expect((await listRequests(shared))[0]!.customers.map((c) => c.siteName)).toEqual(["كايروس للمحاسبة"]);
    await adminSaveTemplate(db.owner, { tenantId: ids3[0]!, name: "أساسي" });
    const applied = await previewCommand(shared, "طبّق قالب أساسي على زبون 2");
    expect([applied.kind, "doubts" in applied ? applied.doubts.map((d) => d.text) : []]).toEqual(["nothing", []]); // قالب واحد لا ثلاث نسخ منه
    await db.close();
  }, 90_000);
});
