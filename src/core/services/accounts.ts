// حسابات الدخول ينشئها مالك المنصة وحده (اتصال مالك الجداول): التسجيل العام مغلق في كل المواقع.
// تُكتب في جداول Better Auth مباشرة بنفس تجزئة كلمة المرور، فتعمل لأي موقع موصول بغرفة التحكم، والحساب ومتجره في معاملة واحدة.
import { randomBytes, randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { DomainError } from "../db/errors";
import { withoutTenant } from "../db/tenant-context";
import type { Database, SqlClient } from "../db/types";
import { EDITIONS, type EditionId } from "../editions";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MIN_PASSWORD = 8;

export function cleanEmail(raw: string): string {
  const email = raw.trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 320) throw new DomainError("VALIDATION", "البريد الإلكتروني غير صالح");
  return email;
}

export function cleanName(raw: string, label: string): string {
  const v = raw.trim();
  if (!v || v.length > 120) throw new DomainError("VALIDATION", `${label} مطلوب (120 حرفاً على الأكثر)`);
  return v;
}

export async function hashNewPassword(password: string): Promise<string> {
  if (password.length < MIN_PASSWORD || password.length > 128) throw new DomainError("VALIDATION", `كلمة المرور من ${MIN_PASSWORD} إلى 128 حرفاً`);
  return hashPassword(password);
}

export async function findUserIdTx(tx: SqlClient, email: string): Promise<string | null> {
  const { rows } = await tx.query<{ id: string }>(`SELECT id FROM auth."user" WHERE lower(email) = $1`, [email]);
  return rows[0]?.id ?? null;
}

export async function insertUserTx(tx: SqlClient, u: { name: string; email: string; passwordHash: string }): Promise<string> {
  const id = randomUUID().replaceAll("-", "");
  await tx.query(`INSERT INTO auth."user" (id, name, email, "emailVerified") VALUES ($1, $2, $3, false)`, [id, u.name, u.email]);
  await tx.query(
    `INSERT INTO auth."account" (id, "accountId", "providerId", "userId", password, "updatedAt") VALUES ($1, $2, 'credential', $2, $3, now())`,
    [randomUUID().replaceAll("-", ""), id, u.passwordHash],
  );
  return id;
}

/** متجر جديد بقطاع القسم، مالكه هذا المستخدم. يعيد معرّفه. */
export async function insertStoreTx(tx: SqlClient, s: { userId: string; name: string; section: EditionId }): Promise<string> {
  await tx.query("SELECT set_config('app.current_user_id', $1, true)", [s.userId]);
  const sector = EDITIONS[s.section].sector;
  const { rows } = await tx.query<{ id: string }>("SELECT app.create_tenant($1, $2, $3::text[], $4) AS id", [`s-${randomBytes(6).toString("hex")}`, s.name, [sector], sector]);
  const id = rows[0]!.id;
  await tx.query("UPDATE tenants SET settings = coalesce(settings, '{}'::jsonb) || jsonb_build_object('section', $2::text) WHERE id = $1", [id, s.section]);
  return id;
}

export interface NewSiteAccount {
  name: string;
  email: string;
  password: string;
  /** null = حساب موظف: يضيفه صاحب المتجر بنفسه من صفحة الفريق. */
  storeName: string | null;
  section: EditionId;
  whatsapp: string | null;
  actor: string;
}

export interface SiteAccountResult {
  /** false = البريد مسجل من قبل: أُضيف له المتجر وبقيت كلمة مروره كما هي. */
  created: boolean;
  customerNo: number | null;
  tenantId: string | null;
  trialEndsAt: Date | null;
}

export async function createSiteAccount(admin: Database, input: NewSiteAccount): Promise<SiteAccountResult> {
  const email = cleanEmail(input.email);
  const name = cleanName(input.name, "اسم الزبون");
  const storeName = input.storeName === null ? null : cleanName(input.storeName, "اسم المتجر");
  const passwordHash = await hashNewPassword(input.password);
  return withoutTenant(admin, async (tx) => {
    const existing = await findUserIdTx(tx, email);
    if (existing && storeName === null) throw new DomainError("VALIDATION", "يوجد حساب بهذا البريد مسبقاً");
    const userId = existing ?? (await insertUserTx(tx, { name, email, passwordHash }));
    if (storeName === null) return { created: true, customerNo: null, tenantId: null, trialEndsAt: null };
    const tenantId = await insertStoreTx(tx, { userId, name: storeName, section: input.section });
    if (input.whatsapp) await tx.query("INSERT INTO customer_contacts (tenant_id, whatsapp) VALUES ($1, $2)", [tenantId, input.whatsapp]);
    await tx.query("INSERT INTO customer_log (tenant_id, kind, summary, actor) VALUES ($1, 'note', $2, $3)", [tenantId, "أُنشئ الحساب من غرفة التحكم", input.actor]);
    const { rows } = await tx.query<{ no: number; ends: Date | string | null }>("SELECT customer_no AS no, trial_ends_at AS ends FROM tenants WHERE id = $1", [tenantId]);
    const row = rows[0]!;
    return { created: !existing, customerNo: Number(row.no), tenantId, trialEndsAt: row.ends ? new Date(row.ends) : null };
  });
}
