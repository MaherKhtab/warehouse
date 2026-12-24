"use server";
// تخصيص النماذج:
//   - setCustomValuesAction: عضو المتجر (مدير فما فوق) يعدّل قيم الخانات المخصصة لسجل في متجره النشط.
//   - بقية الإجراءات لمالك المنصة فقط، عبر اتصال مالك الجداول، ولمتجر واحد يُمرَّر معرّفه صراحةً.
import { revalidatePath } from "next/cache";
import { isFormId, type FieldSettingInput } from "@/core/customization";
import { adminSetFeature } from "@/core/services/features";
import {
  adminApplyTemplate,
  adminCopyFromTenant,
  adminDeleteTemplate,
  adminSaveTemplate,
  adminUpdateTemplate,
} from "@/core/services/customization-templates";
import {
  adminCreateCustomField,
  adminDeleteCustomField,
  adminDiscardDraft,
  adminHasDraft,
  adminPublishDraft,
  adminRestoreRevision,
  adminStartDraft,
  adminSaveFieldSettings,
  adminUpdateCustomField,
  setRecordCustomValues,
  type AdminActor,
} from "@/core/services/customization";
import type { Database } from "@/core/db/types";
import type { ActionState } from "@/lib/action-state";
import { fail, jsonObject, ok, optionalText, text, toErrorState } from "../action-utils";
import { isPlatformAdmin, requireStore, requireUser } from "../auth/session";
import { getRuntime } from "../db";

const SAFE_PATH = /^\/(catalog|locations)(\/[0-9a-f-]{36})?$/i;

export async function setCustomValuesAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await requireStore("manager");
    const form = text(fd, "form");
    if (!isFormId(form)) return fail("نموذج غير معروف");
    await setRecordCustomValues(ctx.db, ctx.tenant.id, form, text(fd, "recordId"), jsonObject(fd, "custom"));
    const path = text(fd, "revalidate");
    if (SAFE_PATH.test(path)) revalidatePath(path);
    return ok("حُفظت الخانات");
  } catch (e) {
    return toErrorState(e);
  }
}

// ── مالك المنصة ──

type AdminContext = { ok: true; admin: Database; actor: AdminActor } | { ok: false; error: ActionState };

async function platformAdmin(): Promise<AdminContext> {
  const session = await requireUser();
  if (!(await isPlatformAdmin())) return { ok: false, error: fail("هذه اللوحة لمالك المنصة فقط") };
  const { admin } = await getRuntime();
  if (!admin) return { ok: false, error: fail("اتصال الإدارة غير مهيأ (MIGRATION_DATABASE_URL)") };
  return { ok: true, admin, actor: { email: session.user.email } };
}

function refresh(tenantId: string) {
  revalidatePath(`/admin/tenants/${tenantId}`);
  // نماذج المتجر تُقرأ من قاعدة البيانات في كل طلب؛ هذا يبطل أي نسخة مخزنة من صفحاته
  revalidatePath("/", "layout");
}

/** نص النجاح: في المسودة لا يصل التعديل إلى العميل حتى النشر. */
async function saved(admin: Database, tenantId: string, live: string): Promise<string> {
  return (await adminHasDraft(admin, tenantId)) ? "حُفظ في المسودة — لن يراه العميل حتى تنشرها" : live;
}

const intOrNull = (v: string): number | null => (v === "" ? null : Number.isInteger(Number(v)) ? Number(v) : NaN);

/** حفظ إعدادات خانات نموذج واحد لمتجر واحد. الحقول: fields[] = مفاتيح، ولكل مفتاح k: hidden.k / required.k / label.k / order.k */
export async function saveFieldSettingsAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await platformAdmin();
    if (!ctx.ok) return ctx.error;
    const tenantId = text(fd, "tenantId");
    const form = text(fd, "form");
    const inputs: FieldSettingInput[] = fd.getAll("fields").filter((k): k is string => typeof k === "string").map((key) => {
      const req = text(fd, `required.${key}`);
      return {
        fieldKey: key,
        hidden: fd.get(`hidden.${key}`) === "on",
        required: req === "yes" ? true : req === "no" ? false : null,
        label: optionalText(fd, `label.${key}`) ?? null,
        sortOrder: intOrNull(text(fd, `order.${key}`)),
      };
    });
    // ترتيب الخانات المخصصة: customOrder = «المرجع=الترتيب»
    const customOrders = fd
      .getAll("customOrder")
      .filter((v): v is string => typeof v === "string")
      .map((v) => {
        const i = v.lastIndexOf("=");
        return { ref: v.slice(0, i), sortOrder: Number(v.slice(i + 1)) };
      });
    const stored = await adminSaveFieldSettings(ctx.admin, tenantId, form, inputs, ctx.actor, "auto", text(fd, "confirmToken"), customOrders);
    refresh(tenantId);
    return ok(await saved(ctx.admin, tenantId, stored === 0 ? "أُعيد النموذج إلى الافتراضي لهذا المتجر" : `حُفظ ${stored} تخصيصاً لهذا المتجر فقط`));
  } catch (e) {
    return toErrorState(e);
  }
}

export async function resetFormSettingsAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await platformAdmin();
    if (!ctx.ok) return ctx.error;
    const tenantId = text(fd, "tenantId");
    await adminSaveFieldSettings(ctx.admin, tenantId, text(fd, "form"), [], ctx.actor, "auto", text(fd, "confirmToken"));
    refresh(tenantId);
    return ok(await saved(ctx.admin, tenantId, "أُعيد النموذج إلى الافتراضي لهذا المتجر"));
  } catch (e) {
    return toErrorState(e);
  }
}

export async function createCustomFieldAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await platformAdmin();
    if (!ctx.ok) return ctx.error;
    const tenantId = text(fd, "tenantId");
    const order = intOrNull(text(fd, "sortOrder"));
    const field = await adminCreateCustomField(ctx.admin, tenantId, {
      form: text(fd, "form"),
      key: text(fd, "key"),
      label: text(fd, "label"),
      type: text(fd, "type"),
      required: fd.get("required") === "on",
      options: typeof fd.get("options") === "string" ? (fd.get("options") as string) : "",
      sortOrder: order ?? undefined,
    }, ctx.actor, "auto", text(fd, "confirmToken"));
    refresh(tenantId);
    return ok(await saved(ctx.admin, tenantId, `أُضيفت الخانة «${field.label}» لهذا المتجر فقط`));
  } catch (e) {
    return toErrorState(e);
  }
}

export async function updateCustomFieldAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await platformAdmin();
    if (!ctx.ok) return ctx.error;
    const tenantId = text(fd, "tenantId");
    const order = intOrNull(text(fd, "sortOrder"));
    const options = fd.get("options");
    await adminUpdateCustomField(ctx.admin, tenantId, text(fd, "fieldId"), {
      label: text(fd, "label"),
      required: fd.get("required") === "on",
      sortOrder: order ?? undefined,
      options: typeof options === "string" ? options : undefined,
    }, ctx.actor, "auto", text(fd, "confirmToken"));
    refresh(tenantId);
    return ok(await saved(ctx.admin, tenantId, "حُفظت الخانة"));
  } catch (e) {
    return toErrorState(e);
  }
}

export async function toggleCustomFieldAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await platformAdmin();
    if (!ctx.ok) return ctx.error;
    const tenantId = text(fd, "tenantId");
    const active = text(fd, "active") === "true";
    await adminUpdateCustomField(ctx.admin, tenantId, text(fd, "fieldId"), { active }, ctx.actor, "auto", text(fd, "confirmToken"));
    refresh(tenantId);
    return ok(await saved(ctx.admin, tenantId, active ? "أُعيد تفعيل الخانة" : "أُرشفت الخانة (القيم محفوظة)"));
  } catch (e) {
    return toErrorState(e);
  }
}

export async function deleteCustomFieldAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await platformAdmin();
    if (!ctx.ok) return ctx.error;
    const tenantId = text(fd, "tenantId");
    await adminDeleteCustomField(ctx.admin, tenantId, text(fd, "fieldId"), ctx.actor, "auto");
    refresh(tenantId);
    return ok(await saved(ctx.admin, tenantId, "حُذفت الخانة وقيمها من هذا المتجر"));
  } catch (e) {
    return toErrorState(e);
  }
}

/** التراجع: point=before يعيد الحالة قبل المراجعة، وpoint=after يعيد نسخة المراجعة نفسها. */
export async function restoreRevisionAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await platformAdmin();
    if (!ctx.ok) return ctx.error;
    const tenantId = text(fd, "tenantId");
    const point = text(fd, "point") === "after" ? "after" : "before";
    const { revision, dropped } = await adminRestoreRevision(ctx.admin, tenantId, text(fd, "revisionId"), point, ctx.actor, text(fd, "confirmToken"));
    refresh(tenantId);
    if (!revision) return ok("الإعدادات مطابقة لتلك الحالة أصلاً؛ لا شيء تغيّر");
    const note = dropped.length > 0 ? ` (أُسقط ${dropped.length} إعداداً لا يناسب قطاعات المتجر الحالية)` : "";
    return ok(`استُعيدت الإعدادات — المراجعة #${revision.seq}${note}`);
  } catch (e) {
    return toErrorState(e);
  }
}

// ── المسودة ──

export async function startDraftAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await platformAdmin();
    if (!ctx.ok) return ctx.error;
    const tenantId = text(fd, "tenantId");
    await adminStartDraft(ctx.admin, tenantId, ctx.actor);
    refresh(tenantId);
    return ok("بدأت مسودة: تعديلاتك لن تظهر للعميل حتى تنشرها");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function publishDraftAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await platformAdmin();
    if (!ctx.ok) return ctx.error;
    const tenantId = text(fd, "tenantId");
    const { revision, dropped } = await adminPublishDraft(ctx.admin, tenantId, ctx.actor);
    refresh(tenantId);
    const note = dropped.length > 0 ? ` (أُسقط ${dropped.length} إعداداً لا يناسب المتجر)` : "";
    return ok(revision ? `نُشرت المسودة للعميل — المراجعة #${revision.seq}${note}` : "نُشرت المسودة (بلا فرق عن الحالي)");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function discardDraftAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await platformAdmin();
    if (!ctx.ok) return ctx.error;
    const tenantId = text(fd, "tenantId");
    await adminDiscardDraft(ctx.admin, tenantId);
    refresh(tenantId);
    return ok("تُجوهلت المسودة؛ إعدادات العميل كما هي");
  } catch (e) {
    return toErrorState(e);
  }
}

/** مفتاح ميزة في صفحة تخصيص المتجر: على المسودة إن وُجدت. */
export async function setTenantFeatureDraftAwareAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await platformAdmin();
    if (!ctx.ok) return ctx.error;
    const tenantId = text(fd, "tenantId");
    const enabled = text(fd, "enabled") === "true";
    await adminSetFeature(ctx.admin, tenantId, text(fd, "feature"), enabled, ctx.actor, "auto", text(fd, "confirmToken"));
    refresh(tenantId);
    revalidatePath("/admin");
    return ok(await saved(ctx.admin, tenantId, enabled ? "فُعّلت الميزة" : "قُفلت الميزة"));
  } catch (e) {
    return toErrorState(e);
  }
}

// ── قوالب التخصيص ──

export async function saveTemplateAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await platformAdmin();
    if (!ctx.ok) return ctx.error;
    const template = await adminSaveTemplate(
      ctx.admin,
      {
        tenantId: text(fd, "tenantId"),
        name: text(fd, "name"),
        description: optionalText(fd, "description"),
        source: text(fd, "source") === "draft" ? "draft" : "live",
        replace: fd.get("replace") === "on",
      },
      ctx.actor,
    );
    revalidatePath("/admin/tenants", "layout");
    return ok(`حُفظ القالب «${template.name}»`);
  } catch (e) {
    return toErrorState(e);
  }
}

export async function updateTemplateAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await platformAdmin();
    if (!ctx.ok) return ctx.error;
    await adminUpdateTemplate(ctx.admin, text(fd, "templateId"), { name: text(fd, "name"), description: optionalText(fd, "description") });
    revalidatePath("/admin/tenants", "layout");
    return ok("حُفظ القالب");
  } catch (e) {
    return toErrorState(e);
  }
}

export async function deleteTemplateAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await platformAdmin();
    if (!ctx.ok) return ctx.error;
    await adminDeleteTemplate(ctx.admin, text(fd, "templateId"));
    revalidatePath("/admin/tenants", "layout");
    return ok("حُذف القالب (المتاجر التي طُبّق عليها لا تتأثر)");
  } catch (e) {
    return toErrorState(e);
  }
}

/** يطبّق قالباً على متجر في مسودة تُراجع قبل النشر. */
export async function applyTemplateAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await platformAdmin();
    if (!ctx.ok) return ctx.error;
    const tenantId = text(fd, "tenantId");
    const { template, dropped } = await adminApplyTemplate(ctx.admin, tenantId, text(fd, "templateId"), { keepFeatures: fd.get("keepFeatures") === "on" }, ctx.actor);
    refresh(tenantId);
    const note = dropped.length > 0 ? ` أُسقط ${dropped.length} إعداداً لا يناسب قطاعات هذا المتجر.` : "";
    return ok(`وُضع القالب «${template.name}» في مسودة. راجع الفروق في الشريط أعلاه ثم انشر.${note}`);
  } catch (e) {
    return toErrorState(e);
  }
}

/** ينسخ إعدادات متجر آخر إلى هذا المتجر في مسودة. */
export async function copyFromTenantAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const ctx = await platformAdmin();
    if (!ctx.ok) return ctx.error;
    const tenantId = text(fd, "tenantId");
    const { dropped } = await adminCopyFromTenant(ctx.admin, tenantId, text(fd, "sourceId"), { keepFeatures: fd.get("keepFeatures") === "on" }, ctx.actor);
    refresh(tenantId);
    const note = dropped.length > 0 ? ` أُسقط ${dropped.length} إعداداً لا يناسب قطاعات هذا المتجر.` : "";
    return ok(`نُسخت الإعدادات إلى مسودة. راجعها في الشريط أعلاه ثم انشر.${note}`);
  } catch (e) {
    return toErrorState(e);
  }
}
