// ما يُطبع على ورق «مركز الهادي» مع اسمه الثابت: هاتفه وعنوانه وسطر أسفل الفاتورة. في tenants.settings، فيدخل النسخة الاحتياطية.
import { DomainError } from "../db/errors";
import { withTenant } from "../db/tenant-context";
import type { Database } from "../db/types";

export interface Paper { phone: string; address: string; note: string }
const LIMITS: Readonly<Record<keyof Paper, readonly [label: string, max: number]>> = { phone: ["الهاتف", 60], address: ["العنوان", 120], note: ["سطر أسفل الفاتورة", 160] };
const KEYS = Object.keys(LIMITS) as (keyof Paper)[];

export async function getPaper(db: Database, tenantId: string): Promise<Paper> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ paper: Partial<Paper> | null }>("SELECT settings->'paper' AS paper FROM tenants WHERE id = $1", [tenantId]);
    return Object.fromEntries(KEYS.map((k) => [k, typeof rows[0]?.paper?.[k] === "string" ? rows[0].paper[k] : ""])) as unknown as Paper;
  });
}

export async function savePaper(db: Database, tenantId: string, input: Paper): Promise<void> {
  const paper = Object.fromEntries(KEYS.map((k) => [k, input[k].replace(/\s+/g, " ").trim()])) as unknown as Paper;
  const long = KEYS.find((k) => paper[k].length > LIMITS[k][1]);
  if (long) throw new DomainError("VALIDATION", `${LIMITS[long][0]} حتى ${LIMITS[long][1]} حرفاً`, [{ key: long, message: "طويل" }]);
  await withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query("UPDATE tenants SET settings = coalesce(settings, '{}'::jsonb) || jsonb_build_object('paper', $2::jsonb) WHERE id = $1 RETURNING id", [tenantId, JSON.stringify(paper)]);
    if (!rows.length) throw new DomainError("VALIDATION", "تعديل بيانات الورق لصاحب المركز وحده");
  });
}
