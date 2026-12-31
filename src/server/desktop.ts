// نسخة سطح المكتب: التفعيل والتجديد من خادم كايروس، ثم فرض النتيجة على قاعدة الجهاز نفسها.
// الشهادة محفوظة في platform_settings (لمالك الجداول وحده)، والقفل يفرضه ما هو موجود أصلاً في قاعدة البيانات
// (app.license_state / app.trial_state): لا يحتاج التطبيق إلى إنترنت إلا عند التفعيل وعند التجديد.
import { connection } from "next/server";
import { DomainError } from "@/core/db/errors";
import type { Database, SqlClient } from "@/core/db/types";
import { ALHADI, DESKTOP, EDITION } from "@/core/edition";
import { setupAlhadi } from "@/core/services/alhadi-setup";
import { APP_CLOCK_SKEW_MS, evaluateAppLicense, type AppLicenseRecord, type AppVerdict } from "@/core/license/app-certificate";
import { parseControl, type AppControl } from "@/core/license/app-control";
import { hashNewPassword, insertStoreTx, insertUserTx } from "@/core/services/accounts";
import { getRuntime } from "./db";
import { readClockMark, writeClockMark } from "./desktop-clock";
import { lanEnabled, open } from "./desktop-lan";

const KEY = "desktop_license";
const DAY = 86_400_000;
const TICK_MS = 5 * 60_000;
const REFRESH_MS = 6 * 3_600_000;
/** الخادم المجاني ينام؛ إيقاظه قد يأخذ دقيقة. */
const WAIT_MS = 100_000;

const device = () => process.env.DESKTOP_DEVICE_ID ?? "";
const expected = () => ({ app: EDITION.id, device: device(), publicKey: process.env.DESKTOP_PUBLIC_KEY ?? "" });
/** حساب التجربة على الجهاز: بلا كلمة مرور معروفة، ويصبح بريد الزبون عند التفعيل. */
const TRIAL_EMAIL = "trial@kairos.local";

async function read(tx: SqlClient): Promise<AppLicenseRecord | null> {
  const { rows } = await tx.query<{ value: AppLicenseRecord }>("SELECT value FROM platform_settings WHERE key = $1", [KEY]);
  return rows[0]?.value ?? null;
}

async function write(tx: SqlClient, record: AppLicenseRecord): Promise<void> {
  await tx.query("INSERT INTO platform_settings (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()", [KEY, JSON.stringify(record)]);
}

/** القرار الآن: الشهادة، وأعلى وقت شوهد في القاعدة وخارجها. */
const decide = (record: AppLicenseRecord | null, now: number): Promise<AppVerdict> =>
  evaluateAppLicense(record && { ...record, lastSeen: Math.max(record.lastSeen, readClockMark()) }, expected(), now);

/** يقيّم الشهادة ويطبّق النتيجة على متجر الجهاز. */
async function enforce(tx: SqlClient, record: AppLicenseRecord | null): Promise<AppVerdict> {
  const now = Date.now();
  const verdict = await decide(record, now);
  if (record && (verdict.ok || verdict.reason === "expired") && now > record.lastSeen) {
    await write(tx, { ...record, lastSeen: now });
    writeClockMark(now);
  }
  const cert = verdict.cert;
  if (cert && (verdict.ok || verdict.reason === "expired")) {
    const end = new Date(cert.expiresAt).toISOString();
    if (cert.plan === "trial") {
      await tx.query(
        "UPDATE tenants SET plan = 'trial', subscription_status = 'trial', trial_ends_at = $1::timestamptz, license_expires_at = $2::timestamptz",
        [end, new Date(cert.expiresAt + DAY).toISOString()],
      );
    } else await tx.query("UPDATE tenants SET plan = 'pro', subscription_status = 'active', trial_ends_at = NULL, license_expires_at = $1::timestamptz", [end]);
  } else await tx.query("UPDATE tenants SET subscription_status = 'suspended'");
  return verdict;
}

/** ميزات التطبيق كما قررتها غرفة التحكم. قائمة كاملة: ما لم يُذكر يعود إلى افتراضيه. */
async function applyControl(tx: SqlClient, control: AppControl | null | undefined): Promise<void> {
  if (!control) return;
  await tx.query("DELETE FROM tenant_features");
  await tx.query(
    "INSERT INTO tenant_features (tenant_id, feature, enabled) SELECT t.id, f.key, f.value::boolean FROM tenants t, jsonb_each_text($1::jsonb) f",
    [JSON.stringify(control.features)],
  );
}

/** يُستدعى عند فتح قاعدة الجهاز: يفرض الحالة فوراً، ثم يعيد الفحص كل دقائق ويجدد حين يوجد إنترنت. */
export async function startDesktop(admin: Database): Promise<void> {
  const verdict = await admin.transaction(async (tx) => enforce(tx, await read(tx)));
  // خانات جديدة وصلت مع تحديث التطبيق، أو تجهيز انقطع في منتصفه (متجر مقفل لا يقبل الكتابة: ينتظر التجديد)
  if (ALHADI && verdict.ok) await setupAlhadi(admin).catch((error: unknown) => console.error("alhadi setup", error));
  if (await lanEnabled(admin)) await open().catch((error: unknown) => console.error("lan", error));
  const refresh = () => void refreshLicense(admin).catch(() => undefined);
  setTimeout(refresh, 3_000).unref();
  setInterval(refresh, REFRESH_MS).unref();
  setInterval(() => void admin.transaction(async (tx) => enforce(tx, await read(tx))).catch(() => undefined), TICK_MS).unref();
}

export async function desktopState(): Promise<{ verdict: AppVerdict; support: string | null; message: string | null; notice: AppControl["notice"] }> {
  await connection(); // حالة هذا الجهاز وقت الطلب، لا وقت البناء
  const { admin } = await getRuntime();
  const record = await admin!.transaction(read);
  const now = Date.now();
  const verdict = await decide(record, now);
  // ما ظهر منتهياً يبقى منتهياً ولو رجعت الساعة بعد ثانية، والوقت يُسجَّل مع الاستعمال لا كل خمس دقائق فقط
  if (verdict.ok || verdict.reason === "expired") {
    const seen = readClockMark();
    if (now - seen > (verdict.ok ? 30_000 : 0)) writeClockMark(now);
  }
  return { verdict, support: record?.support ?? null, message: record?.revoked ?? null, notice: record?.control?.notice ?? null };
}

/** قوالب المهن مفتوحة لهذه النسخة؟ من الشهادة الموقّعة وحدها. */
export async function templatesOpen(): Promise<boolean> {
  if (!DESKTOP || EDITION.id !== "accounting") return false;
  const { verdict } = await desktopState();
  return verdict.ok && verdict.cert.templates === true;
}

// ── الاتصال بخادم كايروس ──

interface Granted { control?: unknown; status: "granted"; token: string; serverTime: number; support: string | null; server: string | null }
type Reply = Granted | { status: "refused"; code: number; message: string } | { status: "offline" };

async function ask(path: string, body: Record<string, string>, server: string | null): Promise<Reply> {
  const base = (server ?? process.env.DESKTOP_SERVER ?? "").replace(/\/+$/, "");
  const until = Date.now() + WAIT_MS;
  for (;;) {
    try {
      const res = await fetch(`${base}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ ...body, version: process.env.DESKTOP_APP_VERSION ?? "", platform: process.env.DESKTOP_PHONE === "1" ? "android" : "windows", hardware: process.env.DESKTOP_HARDWARE_ID ?? "" }),
        signal: AbortSignal.timeout(Math.max(1_000, until - Date.now())),
      });
      // رد ليس من تطبيقنا (صفحة إيقاظ الاستضافة، بوابة واي فاي): نعيد المحاولة حتى المهلة
      if (res.headers.get("content-type")?.includes("application/json")) {
        const data = (await res.json()) as Granted | { status: "refused"; message: string };
        return data.status === "granted" ? data : { status: "refused", code: res.status, message: data.message };
      }
    } catch {
      return { status: "offline" };
    }
    if (Date.now() + 4_000 > until) return { status: "offline" };
    await new Promise((r) => setTimeout(r, 4_000));
  }
}

const CLOCK = "ساعة هذا الجهاز غير صحيحة. اضبط التاريخ والوقت والمنطقة الزمنية ثم حاول مجدداً.";

function recordFrom(g: Granted, old: AppLicenseRecord | null): AppLicenseRecord {
  if (Math.abs(Date.now() - g.serverTime) > APP_CLOCK_SKEW_MS) {
    throw new DomainError("VALIDATION", CLOCK);
  }
  writeClockMark(Date.now()); // وقت مؤكد من الخادم: يمحو علامة ساعة كانت متقدمة
  return { token: g.token, lastSeen: Date.now(), revoked: null, support: g.support, server: g.server, control: parseControl(g.control) ?? old?.control ?? null };
}

const OFFLINE = "تعذر الوصول إلى كايروس. تأكد من اتصال الجهاز بالإنترنت ثم حاول مجدداً.";

/** يسأل الخادم عن حالة النسخة. يعيد رسالة خطأ، أو null عند النجاح. */
export async function refreshLicense(admin: Database): Promise<string | null> {
  const record = await admin.transaction(read);
  if (!record) return "النسخة غير مفعّلة";
  const reply = await ask("/api/app/refresh", { token: record.token, applied: String(record.control?.rev ?? 0) }, record.server);
  if (reply.status === "offline") return OFFLINE;
  // 403 وحدها قرار من كايروس بالإيقاف؛ أي خطأ آخر لا يوقف نسخة تعمل
  if (reply.status === "refused" && reply.code !== 403) return reply.message;
  // ساعة الجهاز متأخرة عن ساعة كايروس: يُحفظ الوقت الحقيقي فيُقفل حتى تُضبط، ولا تطول المدة بإرجاعها
  if (reply.status === "granted" && Date.now() < reply.serverTime - APP_CLOCK_SKEW_MS) {
    const behind = { ...record, lastSeen: Math.max(record.lastSeen, reply.serverTime) };
    writeClockMark(behind.lastSeen);
    await admin.transaction(async (tx) => {
      await write(tx, behind);
      await enforce(tx, behind);
    });
    return CLOCK;
  }
  const next = reply.status === "granted" ? recordFrom(reply, record) : { ...record, revoked: reply.message };
  await admin.transaction(async (tx) => {
    await write(tx, next);
    // قبل التطبيق وبعده: متجر مقفل لا يقبل الكتابة، ومتجر انفتح الآن يأخذ ميزاته
    if ((await enforce(tx, next)).ok) await applyControl(tx, next.control);
  });
  // وصل تغيير جديد: اتصال ثانٍ قصير يخبر غرفة التحكم أنه وصل
  if (!next.revoked && (next.control?.rev ?? 0) > (record.control?.rev ?? 0)) {
    await ask("/api/app/refresh", { token: next.token, applied: String(next.control?.rev ?? 0) }, next.server).catch(() => undefined);
  }
  return next.revoked;
}

type Opened = { ok: true; email: string; tenantId: string } | { ok: false; message: string };

/** أول تشغيل: يبدأ التجربة المجانية، وينشئ المتجر على الجهاز بلا بريد ولا كلمة مرور. */
export async function startTrial(input: { name: string; store: string; whatsapp: string }, password: string): Promise<Opened> {
  return open_("/api/app/trial", input, password);
}

/** تجربة سارية خرج منها صاحبها: كلمة مرور داخلية جديدة ليعود. null = لا تجربة سارية. */
export async function resumeTrial(password: string): Promise<{ email: string; tenantId: string } | null> {
  const { admin } = await getRuntime();
  const passwordHash = await hashNewPassword(password);
  return admin!.transaction(async (tx) => {
    const verdict = await decide(await read(tx), Date.now());
    if (!verdict.ok || verdict.cert.email !== "") return null;
    const { rows } = await tx.query<{ id: string; tenant_id: string }>(`SELECT u.id, m.tenant_id FROM auth."user" u JOIN memberships m ON m.user_id = u.id WHERE u.email = $1`, [TRIAL_EMAIL]);
    if (!rows[0]) return null;
    await tx.query(`UPDATE auth."account" SET password = $2, "updatedAt" = now() WHERE "userId" = $1 AND "providerId" = 'credential'`, [rows[0].id, passwordHash]);
    return { email: TRIAL_EMAIL, tenantId: rows[0].tenant_id };
  });
}

/** يفعّل المتجر في جلسة أُنشئت للتو. */
export async function openSession(token: string, tenantId: string): Promise<void> {
  const { getAuth } = await import("./auth");
  await (await (await getAuth()).$context).internalAdapter.updateSession(token, { activeTenantId: tenantId });
}

/** التفعيل ببريد وكلمة مرور من كايروس. بيانات الجهاز (من التجربة أو من قبلها) تبقى كما هي. */
export async function activateDesktop(email: string, password: string): Promise<Opened> {
  return open_("/api/app/activate", { email, password }, password);
}

/** يأخذ الشهادة، ثم ينشئ الحساب والمتجر على الجهاز أو يحدّث دخول صاحبه. */
async function open_(path: string, body: Record<string, string>, password: string): Promise<Opened> {
  const { admin } = await getRuntime();
  if (!admin) throw new Error("desktop runtime has no admin connection");
  const old = await admin.transaction(read);
  const reply = await ask(path, { ...body, app: EDITION.id, device: device(), deviceName: process.env.DESKTOP_DEVICE_NAME ?? "" }, old?.server ?? null);
  if (reply.status === "offline") return { ok: false, message: OFFLINE };
  if (reply.status === "refused") return { ok: false, message: reply.message };
  const record = recordFrom(reply, old);
  const passwordHash = await hashNewPassword(password);
  const opened = await admin.transaction(async (tx) => {
    const verdict = await evaluateAppLicense(record, expected(), Date.now());
    const cert = verdict.cert;
    if (!cert || cert.device !== device()) return { ok: false as const, message: "شهادة التفعيل غير صالحة. حاول مجدداً." };
    const email = cert.email || TRIAL_EMAIL;
    const { rows } = await tx.query<{ user_id: string; tenant_id: string }>("SELECT user_id, tenant_id FROM memberships WHERE role = 'owner' ORDER BY created_at LIMIT 1");
    let tenantId = rows[0]?.tenant_id;
    if (rows[0]) {
      // متجر الجهاز وبياناته باقية؛ يتغير دخول صاحبه فقط، وتُغلق الجلسات المفتوحة بالدخول السابق (ومنها الهواتف)
      await tx.query(`UPDATE auth."user" SET email = $2, "updatedAt" = now() WHERE id = $1`, [rows[0].user_id, email]);
      await tx.query(`UPDATE auth."account" SET password = $2, "updatedAt" = now() WHERE "userId" = $1 AND "providerId" = 'credential'`, [rows[0].user_id, passwordHash]);
      await tx.query(`DELETE FROM auth."session" WHERE "userId" = $1`, [rows[0].user_id]);
    } else {
      const userId = await insertUserTx(tx, { name: cert.name, email, passwordHash });
      tenantId = await insertStoreTx(tx, { userId, name: cert.store, section: EDITION.id });
    }
    await write(tx, record);
    if ((await enforce(tx, record)).ok) await applyControl(tx, record.control);
    // تجربة هذا الجهاز انتهت من قبل (ثُبّت البرنامج من جديد): الموعد القديم نفسه، والشاشة التالية تشرح
    return { ok: true as const, email, tenantId: tenantId! };
  });
  if (ALHADI && opened.ok) await setupAlhadi(admin).catch((error: unknown) => console.error("alhadi setup", error)); // يُعاد عند التشغيل التالي
  return opened;
}
