// العضوية وربط الجلسة الموثّقة بـ RLS: من يرى ماذا، ومن يعدّل ماذا، ومحاولات التجاوز.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DomainError } from "../src/core/db/errors";
import { memberDatabase, withTenant, withUser } from "../src/core/db/tenant-context";
import { listLocations } from "../src/core/services/locations";
import {
  addMemberByEmail,
  enterStore,
  listMembers,
  listUserStores,
  removeMember,
  updateMemberRole,
} from "../src/core/services/memberships";
import { createTenant, updateTenantSectors } from "../src/core/services/tenants";
import { createTestDb, createTestUser, type TestDb } from "./helpers/db";

let db: TestDb;
type U = Awaited<ReturnType<typeof createTestUser>>;
let alice: U; // مالكة متجر A
let bob: U; // مالك متجر B
let carol: U; // ستُضاف لاحقاً
let storeA: string;
let storeB: string;

const isCode = (code: DomainError["code"]) => (e: unknown) => e instanceof DomainError && e.code === code;

beforeAll(async () => {
  db = await createTestDb();
  alice = await createTestUser(db, "alice");
  bob = await createTestUser(db, "bob");
  carol = await createTestUser(db, "carol");
  storeA = (await createTenant(db.app, { slug: "store-a", name: "متجر أ", sectors: ["clothes"], ownerUserId: alice.id })).id;
  storeB = (await createTenant(db.app, { slug: "store-b", name: "متجر ب", sectors: ["tools"], ownerUserId: bob.id })).id;
});
afterAll(async () => {
  await db.close();
});

describe("store membership", () => {
  it("the creator becomes the owner and sees only their stores", async () => {
    expect((await listUserStores(db.app, alice.id)).map((m) => [m.tenant.slug, m.role])).toEqual([["store-a", "owner"]]);
    expect((await listUserStores(db.app, bob.id)).map((m) => m.tenant.slug)).toEqual(["store-b"]);
    expect(await listUserStores(db.app, carol.id)).toEqual([]);
  });

  it("enterStore verifies membership inside the database", async () => {
    expect((await enterStore(db.app, alice.id, storeA))?.role).toBe("owner");
    expect(await enterStore(db.app, alice.id, storeB)).toBeNull();
    expect(await enterStore(db.app, carol.id, storeA)).toBeNull();
  });

  it("a member-bound database works for its store and refuses any other", async () => {
    const aliceA = memberDatabase(db.app, alice.id, storeA);
    expect((await listLocations(aliceA, storeA)).length).toBeGreaterThan(0);
    await expect(listLocations(aliceA, storeB)).rejects.toSatisfy(isCode("TENANT_MISMATCH"));
    // عضوية مزوّرة: memberDatabase لمستخدم ليس عضواً يفشل عند أول معاملة
    await expect(listLocations(memberDatabase(db.app, carol.id, storeA), storeA)).rejects.toSatisfy(isCode("NOT_A_MEMBER"));
  });

  it("owner adds members by email; unknown emails and duplicates are rejected", async () => {
    const aliceA = memberDatabase(db.app, alice.id, storeA);
    await addMemberByEmail(aliceA, storeA, carol.email.toUpperCase(), "staff");
    expect((await enterStore(db.app, carol.id, storeA))?.role).toBe("staff");
    await expect(addMemberByEmail(aliceA, storeA, "nobody@example.test", "staff")).rejects.toSatisfy(isCode("USER_NOT_FOUND"));
    await expect(addMemberByEmail(aliceA, storeA, carol.email, "manager")).rejects.toSatisfy(isCode("ALREADY_EXISTS"));

    const members = await listMembers(aliceA, storeA);
    expect(members.map((m) => [m.email, m.role])).toEqual([
      [alice.email, "owner"],
      [carol.email, "staff"],
    ]);
  });

  it("non-owners cannot manage members or store settings", async () => {
    const carolA = memberDatabase(db.app, carol.id, storeA);
    await expect(addMemberByEmail(carolA, storeA, bob.email, "owner")).rejects.toSatisfy(isCode("FORBIDDEN_ROLE"));
    await expect(updateMemberRole(carolA, storeA, carol.id, "owner")).rejects.toSatisfy(isCode("FORBIDDEN_ROLE"));
    await expect(removeMember(carolA, storeA, alice.id)).rejects.toSatisfy(isCode("FORBIDDEN_ROLE"));
    // tenants: سياسة التعديل للمالك فقط → لا صفوف قابلة للتعديل
    await expect(updateTenantSectors(carolA, storeA, ["clothes", "tools"], "clothes")).rejects.toBeInstanceOf(DomainError);
    // الموظف يرى أعضاء متجره (قراءة فقط)
    expect((await listMembers(carolA, storeA)).length).toBe(2);
  });

  it("keeps at least one owner", async () => {
    const aliceA = memberDatabase(db.app, alice.id, storeA);
    await expect(updateMemberRole(aliceA, storeA, alice.id, "manager")).rejects.toSatisfy(isCode("LAST_OWNER"));
    await expect(removeMember(aliceA, storeA, alice.id)).rejects.toSatisfy(isCode("LAST_OWNER"));
    // بعد ترقية كارول لمالكة يمكن لأليس التنحي
    await updateMemberRole(aliceA, storeA, carol.id, "owner");
    await updateMemberRole(aliceA, storeA, alice.id, "manager");
    expect((await enterStore(db.app, alice.id, storeA))?.role).toBe("manager");
  });

  it("revoking membership takes effect on the very next transaction", async () => {
    const dave = await createTestUser(db, "dave");
    const bobB = memberDatabase(db.app, bob.id, storeB);
    await addMemberByEmail(bobB, storeB, dave.email, "manager");
    const daveB = memberDatabase(db.app, dave.id, storeB);
    expect((await listLocations(daveB, storeB)).length).toBeGreaterThan(0);
    await removeMember(bobB, storeB, dave.id);
    await expect(listLocations(daveB, storeB)).rejects.toSatisfy(isCode("NOT_A_MEMBER"));
  });
});

describe("bypass attempts with a forged context", () => {
  it("cannot self-join a store that already has members", async () => {
    // سياق مزوّر يدوياً: متجر B + مستخدم كارول (ليست عضوة)
    await expect(
      withTenant(db.app, storeB, async (tx) => {
        await tx.query("SELECT set_config('app.current_user_id', $1, true)", [carol.id]);
        await tx.query("INSERT INTO memberships (tenant_id, user_id, role) VALUES ($1, $2, 'owner')", [storeB, carol.id]);
      }),
    ).rejects.toThrow(/row-level security/);
  });

  it("a user context alone does not reveal other stores", async () => {
    const rows = await withUser(db.app, carol.id, async (tx) => (await tx.query<{ slug: string }>("SELECT slug FROM tenants ORDER BY slug")).rows);
    expect(rows.map((r) => r.slug)).toEqual(["store-a"]);
  });

  it("the app role cannot read auth tables, and the auth role cannot read store data", async () => {
    await expect(withUser(db.app, alice.id, (tx) => tx.query('SELECT email FROM auth."user"'))).rejects.toSatisfy(
      isCode("PERMISSION_DENIED"),
    );
    await expect(
      db.pg.transaction(async (tx) => {
        await tx.query("SET LOCAL ROLE warehouse_auth");
        await tx.query("SELECT id FROM public.tenants");
      }),
    ).rejects.toThrow(/permission denied/);
  });

  it("member directory is unavailable without membership", async () => {
    await expect(
      withTenant(db.app, storeB, (tx) => tx.query("SELECT * FROM app.member_directory()")),
    ).rejects.toSatisfy(isCode("NOT_A_MEMBER"));
  });
});
