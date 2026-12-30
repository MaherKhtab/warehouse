// قالب المهنة داخل تطبيق الجهاز: يختاره صاحب المحل بنفسه، لأن بياناته على جهازه فلا تصلها غرفة التحكم.
// يغيّر الخانات وحدها: الميزات قرار مالك المنصة من غرفة التحكم. ولا يكتب خانات نموذج ليس في القسم، ولا يحذف قيمة مسجّلة.
import { applyOps } from "../console/ops";
import type { TenantCustomization } from "../customization";
import { canonicalSnapshot } from "../customization-snapshot";
import { DomainError } from "../db/errors";
import type { Database } from "../db/types";
import type { EditionDef } from "../editions";
import { getPreset } from "../presets";
import { GALLERY, type GalleryTemplate } from "../template-gallery";
import { adminEdit, applySnapshot, readSnapshot, type AdminActor } from "./customization";

/** القالب الساري: كل خاناته في الصنف مفعّلة عند المتجر، وواحدة على الأقل من خاناته أينما كانت (التوزيع خاناته في الاستلام والحجز). */
export function currentTemplate(c: TenantCustomization, choices: readonly GalleryTemplate[]): GalleryTemplate | null {
  const on = new Set(c.customFields.filter((f) => f.active).map((f) => `${f.form}/${f.key}`));
  return choices.find((t) => {
    const own = t.snapshot.customFields;
    return own.some((f) => on.has(`${f.form}/${f.key}`)) && own.every((f) => f.form !== "template" || on.has(`template/${f.key}`));
  }) ?? null;
}

/** id = null: الوضع العادي بلا قالب. ما كُتب في خانات القالب السابق يبقى محفوظاً ويعود معه. */
export async function chooseOwnTemplate(admin: Database, tenantId: string, id: string | null, edition: EditionDef, actor?: AdminActor): Promise<string | null> {
  const t = id === null ? null : GALLERY.find((g) => g.id === id && g.sites.includes(edition.id));
  if (t === undefined) throw new DomainError("NOT_FOUND", "هذه المهنة غير متاحة هنا");
  const presets = [getPreset(edition.sector)];
  await adminEdit(admin, tenantId, actor, "command", async (tx) => {
    const live = await readSnapshot(tx, tenantId);
    const fields = t
      ? applyOps(live, [{ t: "template", id: t.id, name: t.name }], { presets, edition, now: new Date(), template: () => t.snapshot }).after
      : { settings: [], customFields: live.customFields.map((f) => ({ ...f, active: false })) };
    const after = canonicalSnapshot({ settings: fields.settings, customFields: fields.customFields, features: live.features, timers: live.timers });
    await applySnapshot(tx, tenantId, after, presets);
  }, { mode: "live", command: t ? `اختار قالب ${t.name}` : "عاد إلى الوضع العادي", edition });
  return t?.name ?? null;
}
