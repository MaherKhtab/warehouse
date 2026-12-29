// نسخ تطبيقات سطح المكتب على خادم كايروس: قرار مالك المنصة (تفعيل، مدة، دائمة، إيقاف)، وما يطلبه التطبيق نفسه
// (بدء التجربة، التفعيل، التجديد). كل الاستعلامات باتصال مالك الجداول؛ دور التطبيق لا يرى الجدول أصلاً.
import { verifyPassword } from "better-auth/crypto";
import { DomainError } from "../db/errors";
import { assertUuid, withoutTenant } from "../db/tenant-context";
import type { Database } from "../db/types";
import { APP_NAMES, APP_TRIAL_DAYS, isForever, type AppCertificate, type AppId } from "../license/app-certificate";
import { cleanEmail, cleanName, hashNewPassword } from "./accounts";

interface Row {
  id: string; app: AppId; email: string | null; customer_name: string; store_name: string; whatsapp: string | null; password_hash: string | null;
  plan: "trial" | "pro"; suspended: boolean; days: number | null; expires_at: Date | string | null; activated_at: Date | string | null;
  device_id: string | null; device_name: string | null; last_seen_at: Date | string | null; created_at: Date | string; templates: boolean;
}

const date = (v: Date | string | null) => (v === null ? null : new Date(v));

export type AppLicenseStatus = "waiting" | "trial" | "active" | "expired" | "suspended";

export interface AppLicense {
  id: string; app: AppId; customerName: string; storeName: string; whatsapp: string | null;
  /** null = تجربة بدأها الزبون وحده، ولم يُنشأ له دخول بعد. */
  email: string | null;
  status: AppLicenseStatus;
  /** بدأت مدتها (فُعّلت مرة على الأقل). */
  started: boolean;
  /** المدة التي ستبدأ عند أول تفعيل؛ null = دائمة. */
  days: number | null;
  permanent: boolean;
  /** قوالب المهن مفتوحة لهذه النسخة (تطبيق المحاسبة). */
  templates: boolean;
  deviceName: string | null; expiresAt: Date | null; lastSeenAt: Date | null; createdAt: Date;
}

function toLicense(r: Row, now: number): AppLicense {
  const expiresAt = date(r.expires_at);
  const status: AppLicenseStatus = r.suspended ? "suspended"
    : expiresAt && expiresAt.getTime() <= now ? "expired"
    : r.device_id === null ? "waiting"
    : r.plan === "pro" ? "active" : "trial";
  return {
    id: r.id, app: r.app, email: r.email, customerName: r.customer_name, storeName: r.store_name, whatsapp: r.whatsapp, status,
    started: r.activated_at !== null, days: r.days, permanent: expiresAt ? isForever(expiresAt.getTime()) : r.days === null, templates: r.templates,
    deviceName: r.device_name, expiresAt, lastSeenAt: date(r.last_seen_at), createdAt: new Date(r.created_at),
  };
}

export async function listAppLicenses(admin: Database, now = Date.now()): Promise<AppLicense[]> {
  return withoutTenant(admin, async (tx) => (await tx.query<Row>("SELECT * FROM app_licenses ORDER BY created_at DESC")).rows.map((r) => toLicense(r, now)));
}

/** مدة يقررها مالك المنصة: عدد أيام، أو null = دائمة. */
export type Term = number | null;
function assertTerm(days: Term): void {
  if (days !== null && !(Number.isInteger(days) && days >= 1 && days <= 3650)) throw new DomainError("VALIDATION", "المدة من يوم إلى 3650 يوماً، أو دائمة");
}

/** نهاية المدة: الدائمة بلا نهاية، والمحددة تُضاف إلى ما بقي (ومن اليوم إن انتهت أو كانت دائمة). $n = الأيام. */
const endsAt = (n: string) => `CASE WHEN ${n}::int IS NULL THEN '9999-12-31T00:00:00Z'::timestamptz
  ELSE (CASE WHEN expires_at > now() AND expires_at < '9000-01-01' THEN expires_at ELSE now() END) + make_interval(days => ${n}::int) END`;

const taken = (app: AppId) => new DomainError("VALIDATION", `لهذا البريد نسخة من ${APP_NAMES[app]} من قبل. أعطه منها كلمة مرور جديدة، أو استعمل بريداً آخر.`);

export interface NewAppLicense { app: AppId; name: string; storeName: string; email: string; password: string; days: Term; whatsapp: string | null; actor: string }

export async function createAppLicense(admin: Database, input: NewAppLicense): Promise<void> {
  assertTerm(input.days);
  const email = cleanEmail(input.email);
  const name = cleanName(input.name, "اسم الزبون");
  const store = cleanName(input.storeName, "اسم المتجر");
  const hash = await hashNewPassword(input.password);
  await withoutTenant(admin, async (tx) => {
    const { rows } = await tx.query(
      `INSERT INTO app_licenses (app, email, customer_name, store_name, whatsapp, password_hash, plan, days, actor)
       VALUES ($1, $2, $3, $4, $5, $6, 'pro', $7, $8) ON CONFLICT (app, email) DO NOTHING RETURNING id`,
      [input.app, email, name, store, input.whatsapp, hash, input.days, input.actor],
    );
    if (rows.length === 0) throw taken(input.app);
  });
}

/** يعطي صاحب تجربة دخوله الدائم أو المحدد المدة. جهازه يبقى له، فيُدخل البريد وكلمة المرور ويكمل على بياناته. */
export async function approveTrial(admin: Database, id: string, input: { email: string; password: string; days: Term }): Promise<AppLicense> {
  assertUuid(id);
  assertTerm(input.days);
  const email = cleanEmail(input.email);
  const hash = await hashNewPassword(input.password);
  const { rows } = await withoutTenant(admin, async (tx) => {
    const { rows: found } = await tx.query<Row>("SELECT * FROM app_licenses WHERE id = $1 FOR UPDATE", [id]);
    if (!found[0] || found[0].email !== null) throw new DomainError("VALIDATION", "هذه النسخة ليست تجربة تنتظر التفعيل");
    const { rows: used } = await tx.query("SELECT 1 FROM app_licenses WHERE app = $1 AND email = $2", [found[0].app, email]);
    if (used.length) throw taken(found[0].app);
    // المدة المدفوعة من اليوم: ما بقي من التجربة لا يُضاف إليها
    return tx.query<Row>(
      `UPDATE app_licenses SET email = $2, password_hash = $3, plan = 'pro', days = $4, suspended = false,
              expires_at = CASE WHEN $4::int IS NULL THEN '9999-12-31T00:00:00Z'::timestamptz ELSE now() + make_interval(days => $4::int) END
        WHERE id = $1 RETURNING *`,
      [id, email, hash, input.days],
    );
  });
  return toLicense(rows[0]!, Date.now());
}

/** تجديد: مدة محددة تُضاف، أو دائمة. ما لم يُفعَّل بعد تتغير مدته التي ستبدأ عند التفعيل. */
export async function renewAppLicense(admin: Database, id: string, days: Term): Promise<void> {
  assertUuid(id);
  assertTerm(days);
  const { rows } = await withoutTenant(admin, (tx) =>
    tx.query(
      `UPDATE app_licenses SET suspended = false, days = $2, plan = CASE WHEN email IS NULL THEN 'trial' ELSE 'pro' END,
              expires_at = CASE WHEN activated_at IS NULL THEN NULL ELSE ${endsAt("$2")} END
        WHERE id = $1 AND (email IS NOT NULL OR $2::int IS NOT NULL) RETURNING id`,
      [id, days],
    ));
  if (rows.length === 0) throw new DomainError("VALIDATION", "التجربة تُمدَّد بالأيام فقط. للنسخة الدائمة أعطه بريداً وكلمة مرور أولاً.");
}

export const APP_LICENSE_OPS = ["suspend", "resume", "delete", "templates_on", "templates_off"] as const;
export type AppLicenseOp = (typeof APP_LICENSE_OPS)[number];
const OP_SQL: Readonly<Record<AppLicenseOp, string>> = {
  suspend: "UPDATE app_licenses SET suspended = true WHERE id = $1",
  resume: "UPDATE app_licenses SET suspended = false WHERE id = $1",
  delete: "DELETE FROM app_licenses WHERE id = $1",
  templates_on: "UPDATE app_licenses SET templates = true WHERE id = $1 AND app = 'accounting'",
  templates_off: "UPDATE app_licenses SET templates = false WHERE id = $1",
};

export async function runAppLicenseOp(admin: Database, id: string, op: AppLicenseOp): Promise<void> {
  assertUuid(id);
  const { rows } = await withoutTenant(admin, (tx) => tx.query(`${OP_SQL[op]} RETURNING id`, [id]));
  if (rows.length === 0) throw new DomainError("NOT_FOUND", "النسخة غير موجودة");
}

/** كلمة مرور جديدة: تحرّر النسخة من جهازها السابق وتنتظر جهازاً (نفسه أو غيره). المدة لا تتغير. */
export async function resetAppPassword(admin: Database, id: string, password: string): Promise<AppLicense> {
  assertUuid(id);
  const hash = await hashNewPassword(password);
  const { rows } = await withoutTenant(admin, (tx) =>
    tx.query<Row>("UPDATE app_licenses SET password_hash = $2, device_id = NULL, device_name = NULL WHERE id = $1 AND email IS NOT NULL RETURNING *", [id, hash]));
  if (!rows[0]) throw new DomainError("NOT_FOUND", "النسخة غير موجودة");
  return toLicense(rows[0], Date.now());
}

// ═══════════════ التطبيق نفسه ═══════════════

export type AppRefusal = "credentials" | "used" | "suspended" | "moved" | "deleted" | "has_login";
export const APP_REFUSAL_TEXT: Readonly<Record<AppRefusal, string>> = {
  credentials: "البريد أو كلمة المرور غير صحيحة",
  used: "هذه النسخة مفعّلة على جهاز آخر. لتعمل عليها من هنا افتح رابط «هواتف المحل» من ذلك الجهاز، أو اطلب من كايروس نقلها إلى هذا الجهاز.",
  suspended: "أوقفت كايروس هذه النسخة. تواصل معها لإعادة التفعيل.",
  moved: "نُقلت هذه النسخة إلى جهاز آخر، أو صدرت لها كلمة مرور جديدة.",
  deleted: "أُلغيت هذه النسخة. تواصل مع كايروس.",
  has_login: "لهذا الجهاز نسخة مفعّلة من قبل. ادخل بالبريد وكلمة المرور اللذين أرسلتهما لك كايروس.",
};
export type AppGrant = { ok: true; cert: AppCertificate } | { ok: false; reason: AppRefusal };

function certificate(r: Row, device: string, now: number): AppCertificate {
  return {
    kind: "app", license: r.id, app: r.app, device, email: r.email ?? "", name: r.customer_name, store: r.store_name, plan: r.plan, ...(r.templates ? { templates: true as const } : {}),
    issuedAt: now, expiresAt: new Date(r.expires_at!).getTime(),
  };
}

/** أول تشغيل: تجربة سبعة أيام بلا بريد، مرة واحدة لكل جهاز. إعادة التثبيت تعيد التجربة نفسها بموعدها نفسه. */
export async function startAppTrial(
  admin: Database,
  input: { app: AppId; device: string; deviceName: string; name: string; storeName: string; whatsapp: string },
  now = Date.now(),
): Promise<AppGrant> {
  const name = cleanName(input.name, "اسمك");
  const store = cleanName(input.storeName, "اسم المحل");
  return withoutTenant(admin, async (tx) => {
    const { rows: login } = await tx.query("SELECT 1 FROM app_licenses WHERE app = $1 AND email IS NOT NULL AND (device_id = $2 OR trial_device = $2)", [input.app, input.device]);
    if (login.length) return { ok: false, reason: "has_login" };
    const { rows } = await tx.query<Row>(
      `INSERT INTO app_licenses (app, customer_name, store_name, whatsapp, days, device_id, trial_device, device_name, activated_at, last_seen_at, expires_at)
       VALUES ($1, $2, $3, $4, ${APP_TRIAL_DAYS}, $5, $5, $6, now(), now(), now() + make_interval(days => ${APP_TRIAL_DAYS}))
       ON CONFLICT (app, trial_device) DO UPDATE SET last_seen_at = now() RETURNING *`,
      [input.app, name, store, input.whatsapp, input.device, input.deviceName.slice(0, 120)],
    );
    const r = rows[0]!;
    return r.suspended ? { ok: false, reason: "suspended" } : { ok: true, cert: certificate(r, input.device, now) };
  });
}

export async function activateApp(
  admin: Database,
  input: { app: AppId; email: string; password: string; device: string; deviceName: string },
  now = Date.now(),
): Promise<AppGrant> {
  const email = input.email.trim().toLowerCase();
  const { rows } = await withoutTenant(admin, (tx) => tx.query<Row>("SELECT * FROM app_licenses WHERE app = $1 AND email = $2", [input.app, email]));
  const found = rows[0];
  if (!found?.password_hash) {
    await hashNewPassword("no-such-license"); // نفس زمن الرد: لا يكشف أن البريد غير موجود
    return { ok: false, reason: "credentials" };
  }
  if (!(await verifyPassword({ hash: found.password_hash, password: input.password }))) return { ok: false, reason: "credentials" };
  if (found.suspended) return { ok: false, reason: "suspended" };
  // الشرط والحجز في جملة واحدة: جهازان في اللحظة نفسها لا يأخذان النسخة معاً
  const { rows: got } = await withoutTenant(admin, (tx) =>
    tx.query<Row>(
      `UPDATE app_licenses SET device_id = $2, device_name = $3, last_seen_at = now(), activated_at = coalesce(activated_at, now()),
              expires_at = coalesce(expires_at, CASE WHEN days IS NULL THEN '9999-12-31T00:00:00Z'::timestamptz ELSE now() + make_interval(days => days) END)
        WHERE id = $1 AND password_hash = $4 AND NOT suspended AND (device_id IS NULL OR device_id = $2) RETURNING *`,
      [found.id, input.device, input.deviceName.slice(0, 120), found.password_hash],
    ));
  return got[0] ? { ok: true, cert: certificate(got[0], input.device, now) } : { ok: false, reason: "used" };
}

/** تجديد الشهادة لجهاز مفعّل. الشهادة الحالية (وقد تحقق المستدعي من توقيعها) هي إثبات هويته. */
export async function refreshApp(admin: Database, cert: AppCertificate, now = Date.now()): Promise<AppGrant> {
  const { rows } = await withoutTenant(admin, (tx) =>
    tx.query<Row>("UPDATE app_licenses SET last_seen_at = CASE WHEN device_id = $2 THEN now() ELSE last_seen_at END WHERE id = $1 RETURNING *", [cert.license, cert.device]));
  const r = rows[0];
  if (!r) return { ok: false, reason: "deleted" };
  if (r.device_id !== cert.device) return { ok: false, reason: "moved" };
  if (r.suspended) return { ok: false, reason: "suspended" };
  // صار له بريد وكلمة مرور ولم يُدخلهما بعد: تبقى تجربته بموعدها، ولا تُفتح النسخة المدفوعة إلا بهما
  if (r.email !== null && cert.email === "") return { ok: true, cert: { ...cert, templates: r.templates ? true : undefined, issuedAt: now } };
  return { ok: true, cert: certificate(r, cert.device, now) };
}
