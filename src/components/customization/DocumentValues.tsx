// قيم الخانات المخصصة لمستند واحد (مكوّن خادم). لا يظهر شيء إن لم تكن للمتجر خانات في هذا النموذج.
import type { FormId } from "@/core/customization";
import type { Database } from "@/core/db/types";
import { getCustomValues, getTenantCustomization } from "@/core/services/customization";
import { CustomValueList } from "./CustomValueList";

export async function DocumentValues({ db, tenantId, form, recordId }: { db: Database; tenantId: string; form: FormId; recordId: string }) {
  const [c, values] = await Promise.all([getTenantCustomization(db, tenantId), getCustomValues(db, tenantId, form, [recordId])]);
  const own = values.get(recordId);
  return own ? <CustomValueList form={form} fields={c.customFields} values={own} /> : null;
}
