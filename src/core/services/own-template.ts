// قالب المهنة داخل تطبيق الجهاز: يختاره صاحب المحل بنفسه، لأن بياناته على جهازه فلا تصلها غرفة التحكم.
// المحرك نفسه: لا يقفل وحدة مدفوعة، ولا يكتب خانات نموذج ليس في القسم، ولا يحذف قيمة مسجّلة.
import { applyOps } from "../console/ops";
import type { TenantCustomization } from "../customization";
import { canonicalSnapshot } from "../customization-snapshot";
import { DomainError } from "../db/errors";
import type { Database } from "../db/types";
import type { EditionDef } from "../editions";
import { OPT_IN_FEATURES } from "../features";
import { getPreset } from "../presets";
import { GALLERY, type GalleryTemplate } from "../template-gallery";
import { adminEdit, applySnapshot, readSnapshot, type AdminActor } from "./customization";

/** القالب الساري: كل خاناته الخاصة بالصنف مفعّلة عند المتجر. */
export function currentTemplate(c: TenantCustomization, choices: readonly GalleryTemplate[]): GalleryTemplate | null {
  const on = new Set(c.customFields.filter((f) => f.active).map((f) => `${f.form}/${f.key}`));
  return choices.find((t) => {
    const own = t.snapshot.customFields.filter((f) => f.form === "template");
    return own.length > 0 && own.every((f) => on.has(`template/${f.key}`));
  }) ?? null;
}

/** id = null: الوضع العادي بلا قالب. ما كُتب في خانات القالب السابق يبقى محفوظاً ويعود معه. */
export async function chooseOwnTemplate(admin: Database, tenantId: string, id: string | null, edition: EditionDef, actor?: AdminActor): Promise<string | null> {
  const t = id === null ? null : GALLERY.find((g) => g.id === id && g.sites.includes(edition.id));
  if (t === undefined) throw new DomainError("NOT_FOUND", "هذه المهنة غير متاحة هنا");
  const presets = [getPreset(edition.sector)];
  await adminEdit(admin, tenantId, actor, "command", async (tx) => {
    const live = await readSnapshot(tx, tenantId);
    const after = t
      ? applyOps(live, [{ t: "template", id: t.id, name: t.name }], { presets, edition, now: new Date(), template: () => t.snapshot }).after
      : canonicalSnapshot({
          settings: [],
          customFields: live.customFields.map((f) => ({ ...f, active: false })),
          features: Object.fromEntries(Object.entries(live.features).filter(([f]) => (OPT_IN_FEATURES as ReadonlySet<string>).has(f))),
          timers: live.timers,
        });
    await applySnapshot(tx, tenantId, after, presets);
  }, { mode: "live", command: t ? `اختار قالب ${t.name}` : "عاد إلى الوضع العادي", edition });
  return t?.name ?? null;
}
