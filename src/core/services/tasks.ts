// المهام وإنتاجية العمال، إعادة التعبئة من الاحتياط، وتحسين مواقع الأصناف (Slotting).
// كل مهمة نقل تنتهي بحركة transfer في الدفتر (مفتاح idempotency = task:<id>) — لا أرصدة تُكتب مباشرة.
import { DomainError } from "../db/errors";
import { withTenant } from "../db/tenant-context";
import type { Database, SqlClient } from "../db/types";
import { postMovement, type Quantity } from "./inventory";

const num = (v: string | number | null | undefined) => Number(v ?? 0);
const toDate = (v: Date | string) => (v instanceof Date ? v : new Date(v));

export type TaskKind = "pick" | "putaway" | "replenish" | "move" | "count" | "pack" | "load";
export type TaskStatus = "open" | "in_progress" | "done" | "cancelled";

export const TASK_LABELS: Readonly<Record<TaskKind, string>> = {
  pick: "تجهيز",
  putaway: "تسكين",
  replenish: "إعادة تعبئة",
  move: "نقل",
  count: "جرد",
  pack: "تغليف",
  load: "تحميل",
};

export interface TaskInput {
  kind: TaskKind;
  priority?: number;
  variantId?: string;
  fromLocationId?: string;
  toLocationId?: string;
  quantity?: Quantity;
  lotCode?: string;
  reference?: string;
  note?: string;
  assignedTo?: string;
}

async function insertTask(tx: SqlClient, tenantId: string, t: TaskInput): Promise<string> {
  const { rows } = await tx.query<{ id: string }>(
    `INSERT INTO warehouse_tasks (tenant_id, kind, priority, variant_id, from_location_id, to_location_id, quantity, lot_code, reference, note, assigned_to)
     VALUES ($1, $2, $3, $4, $5, $6, $7::numeric, $8, $9, $10, $11) RETURNING id`,
    [tenantId, t.kind, t.priority ?? 5, t.variantId ?? null, t.fromLocationId ?? null, t.toLocationId ?? null,
      t.quantity === undefined ? null : String(t.quantity), t.lotCode ?? null, t.reference ?? null, t.note ?? null, t.assignedTo ?? null],
  );
  return (rows[0] as { id: string }).id;
}

export async function createTask(db: Database, tenantId: string, input: TaskInput): Promise<{ id: string }> {
  return withTenant(db, tenantId, async (tx) => ({ id: await insertTask(tx, tenantId, input) }));
}

export interface WarehouseTask {
  id: string;
  kind: TaskKind;
  status: TaskStatus;
  priority: number;
  sku: string | null;
  fromPath: string | null;
  toPath: string | null;
  quantity: number | null;
  lotCode: string | null;
  reference: string | null;
  note: string | null;
  assignedTo: string | null;
  createdAt: Date;
  startedAt: Date | null;
}

const TASK_SELECT = `
  SELECT k.id, k.kind, k.status, k.priority, v.sku, f.path AS from_path, t.path AS to_path, k.quantity::text AS quantity,
         k.lot_code, k.reference, k.note, k.assigned_to, k.created_at, k.started_at
    FROM warehouse_tasks k
    LEFT JOIN product_variants v ON v.tenant_id = k.tenant_id AND v.id = k.variant_id
    LEFT JOIN stock_locations f ON f.tenant_id = k.tenant_id AND f.id = k.from_location_id
    LEFT JOIN stock_locations t ON t.tenant_id = k.tenant_id AND t.id = k.to_location_id`;

type TaskRow = {
  id: string; kind: TaskKind; status: TaskStatus; priority: number; sku: string | null; from_path: string | null; to_path: string | null;
  quantity: string | null; lot_code: string | null; reference: string | null; note: string | null; assigned_to: string | null;
  created_at: Date; started_at: Date | null;
};

function toTask(r: TaskRow): WarehouseTask {
  return {
    id: r.id, kind: r.kind, status: r.status, priority: Number(r.priority), sku: r.sku, fromPath: r.from_path, toPath: r.to_path,
    quantity: r.quantity === null ? null : num(r.quantity), lotCode: r.lot_code, reference: r.reference, note: r.note,
    assignedTo: r.assigned_to, createdAt: toDate(r.created_at), startedAt: r.started_at ? toDate(r.started_at) : null,
  };
}

export async function listOpenTasks(db: Database, tenantId: string): Promise<WarehouseTask[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<TaskRow>(`${TASK_SELECT} WHERE k.status IN ('open', 'in_progress') ORDER BY k.priority, k.created_at LIMIT 200`);
    return rows.map(toTask);
  });
}

/** طول البادئة المشتركة لمسارين (مستوى بمستوى) — مقياس قرب بسيط بين موقعين في الشجرة. */
export function pathAffinity(a: string | null, b: string | null): number {
  if (!a || !b) return 0;
  const x = a.split("/");
  const y = b.split("/");
  let i = 0;
  while (i < x.length && i < y.length && x[i] === y[i]) i++;
  return i;
}

/**
 * تداخل المهام (Task interleaving): المهمة التالية للعامل = مهمته الجارية إن وُجدت، وإلا الأعلى أولوية
 * ثم الأقرب لآخر موقع أنهى فيه عملاً (لا يمشي فارغاً عبر المستودع)، ثم الأقدم.
 */
export async function nextTaskFor(db: Database, tenantId: string, userId: string): Promise<WarehouseTask | null> {
  return withTenant(db, tenantId, async (tx) => {
    const mine = await tx.query<TaskRow>(`${TASK_SELECT} WHERE k.status = 'in_progress' AND k.assigned_to = $1 ORDER BY k.started_at LIMIT 1`, [userId]);
    if (mine.rows[0]) return toTask(mine.rows[0]);
    const last = await tx.query<{ path: string | null }>(
      `SELECT t.path FROM warehouse_tasks k LEFT JOIN stock_locations t ON t.tenant_id = k.tenant_id AND t.id = coalesce(k.to_location_id, k.from_location_id)
        WHERE k.completed_by = $1 AND k.status = 'done' ORDER BY k.completed_at DESC LIMIT 1`,
      [userId],
    );
    const here = last.rows[0]?.path ?? null;
    const { rows } = await tx.query<TaskRow>(
      `${TASK_SELECT} WHERE k.status = 'open' AND (k.assigned_to IS NULL OR k.assigned_to = $1) ORDER BY k.priority, k.created_at LIMIT 100`,
      [userId],
    );
    const best = rows
      .map(toTask)
      .sort((a, b) => a.priority - b.priority || pathAffinity(here, b.fromPath) - pathAffinity(here, a.fromPath) || a.createdAt.getTime() - b.createdAt.getTime())[0];
    return best ?? null;
  });
}

export async function startTask(db: Database, tenantId: string, taskId: string, userId: string): Promise<void> {
  await withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query(
      `UPDATE warehouse_tasks SET status = 'in_progress', started_at = now(), assigned_to = $2
        WHERE id = $1 AND status = 'open' AND (assigned_to IS NULL OR assigned_to = $2) RETURNING id`,
      [taskId, userId],
    );
    if (rows.length === 0) throw new DomainError("VALIDATION", "المهمة لم تعد متاحة (أخذها عامل آخر أو أُغلقت)");
  });
}

/** إنهاء المهمة: مهام النقل (تسكين/تعبئة/نقل) تسجّل حركة transfer مرتبطة بالمهمة في المعاملة نفسها. */
export async function completeTask(db: Database, tenantId: string, taskId: string, userId: string): Promise<void> {
  await withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ kind: TaskKind; status: TaskStatus; variant_id: string | null; from_location_id: string | null; to_location_id: string | null; quantity: string | null; lot_code: string | null; reference: string | null }>(
      `SELECT kind, status, variant_id, from_location_id, to_location_id, quantity::text AS quantity, lot_code, reference
         FROM warehouse_tasks WHERE id = $1 FOR UPDATE`,
      [taskId],
    );
    const t = rows[0];
    if (!t) throw new DomainError("NOT_FOUND", "المهمة غير موجودة");
    if (t.status === "done") return;
    if (t.status === "cancelled") throw new DomainError("VALIDATION", "المهمة ملغاة");
    if (["putaway", "replenish", "move"].includes(t.kind) && t.variant_id && t.from_location_id && t.to_location_id && t.quantity) {
      await postMovement(tx, tenantId, {
        type: "transfer",
        variantId: t.variant_id,
        fromLocationId: t.from_location_id,
        toLocationId: t.to_location_id,
        quantity: t.quantity,
        lotCode: t.lot_code ?? undefined,
        reference: t.reference ?? undefined,
        note: TASK_LABELS[t.kind],
        actor: userId,
        idempotencyKey: `task:${taskId}`,
        documentType: "task",
        documentId: taskId,
      });
    }
    await tx.query(
      `UPDATE warehouse_tasks SET status = 'done', completed_at = now(), completed_by = $2,
              started_at = coalesce(started_at, now()), assigned_to = coalesce(assigned_to, $2)
        WHERE id = $1`,
      [taskId, userId],
    );
  });
}

export async function cancelTask(db: Database, tenantId: string, taskId: string): Promise<void> {
  await withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query(`UPDATE warehouse_tasks SET status = 'cancelled', completed_at = now() WHERE id = $1 AND status IN ('open', 'in_progress') RETURNING id`, [taskId]);
    if (rows.length === 0) throw new DomainError("VALIDATION", "لا يمكن إلغاء مهمة منتهية");
  });
}

// ═══════════════ إنتاجية العمال ═══════════════

export interface LaborRow {
  userId: string;
  tasks: number;
  picks: number;
  units: number;
  /** متوسط دقائق المهمة (من البدء للإنهاء). */
  avgMinutes: number | null;
  /** مهام + سطور تجهيز في الساعة الفعلية للعمل. */
  perHour: number | null;
  byKind: Partial<Record<TaskKind, number>>;
}

/** أقل زمن عمل (دقائق) يُحسب له معدل بالساعة. */
export const MIN_RATE_MINUTES = 15;

export async function getLaborReport(db: Database, tenantId: string, days = 7): Promise<LaborRow[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows: tasks } = await tx.query<{ user_id: string; kind: TaskKind; n: string; units: string; minutes: string }>(
      `SELECT completed_by AS user_id, kind, count(*)::text AS n, coalesce(sum(quantity), 0)::text AS units,
              coalesce(sum(extract(epoch FROM (completed_at - started_at)) / 60), 0)::text AS minutes
         FROM warehouse_tasks
        WHERE status = 'done' AND completed_by IS NOT NULL AND completed_at > now() - make_interval(days => $1)
        GROUP BY completed_by, kind`,
      [days],
    );
    const { rows: picks } = await tx.query<{ user_id: string; n: string; units: string; span: string }>(
      // تأكيدات التجهيز من سجل التدقيق: الفاعل فيه معرّف المستخدم الذي ضبطه app.enter_tenant (لا اسم يُكتب يدوياً)
      `SELECT actor AS user_id, count(*)::text AS n, sum((summary ->> 'quantity')::numeric)::text AS units,
              (extract(epoch FROM (max(occurred_at) - min(occurred_at))) / 60)::text AS span
         FROM audit_events
        WHERE entity = 'pick_lines' AND action = 'update' AND summary ->> 'picked_at' IS NOT NULL
          AND actor IS NOT NULL AND occurred_at > now() - make_interval(days => $1)
        GROUP BY actor`,
      [days],
    );
    const users = new Set([...tasks.map((t) => t.user_id), ...picks.map((p) => p.user_id)]);
    return [...users]
      .map((u) => {
        const mine = tasks.filter((t) => t.user_id === u);
        const p = picks.find((x) => x.user_id === u);
        const taskCount = mine.reduce((n, t) => n + num(t.n), 0);
        const minutes = mine.reduce((n, t) => n + num(t.minutes), 0);
        const pickCount = num(p?.n);
        // ساعات العمل = زمن المهام الفعلي + امتداد جلسات التجهيز. أقل من 15 دقيقة عمل لا يكفي لمعدل صادق
        // (4 سطور في ثوانٍ ليست «240 في الساعة») فيُعرض «—» بدل رقم مضخّم.
        const workMinutes = minutes + num(p?.span);
        return {
          userId: u,
          tasks: taskCount,
          picks: pickCount,
          units: mine.reduce((n, t) => n + num(t.units), 0) + num(p?.units),
          avgMinutes: taskCount ? Math.round((minutes / taskCount) * 10) / 10 : null,
          perHour: taskCount + pickCount && workMinutes >= MIN_RATE_MINUTES ? Math.round(((taskCount + pickCount) / workMinutes) * 60 * 10) / 10 : null,
          byKind: Object.fromEntries(mine.map((t) => [t.kind, num(t.n)])),
        };
      })
      .sort((a, b) => b.tasks + b.picks - (a.tasks + a.picks));
  });
}

// ═══════════════ إعادة التعبئة ═══════════════

export interface ReplenishmentRule {
  id: string;
  variantId: string;
  sku: string;
  pickLocationId: string;
  pickPath: string;
  minQty: number;
  maxQty: number;
  current: number;
  /** في الحد الأدنى أو دونه — يحتاج تعبئة. */
  low: boolean;
  openTask: boolean;
}

export async function setReplenishmentRule(
  db: Database,
  tenantId: string,
  input: { variantId: string; pickLocationId: string; minQty: Quantity; maxQty: Quantity },
): Promise<void> {
  if (!(Number(input.maxQty) > Number(input.minQty))) throw new DomainError("VALIDATION", "الحد الأعلى يجب أن يتجاوز الحد الأدنى");
  await withTenant(db, tenantId, async (tx) => {
    await tx.query(
      `INSERT INTO replenishment_rules (tenant_id, variant_id, pick_location_id, min_qty, max_qty)
       VALUES ($1, $2, $3, $4::numeric, $5::numeric)
       ON CONFLICT (tenant_id, variant_id, pick_location_id) DO UPDATE SET min_qty = EXCLUDED.min_qty, max_qty = EXCLUDED.max_qty, is_active = true`,
      [tenantId, input.variantId, input.pickLocationId, String(input.minQty), String(input.maxQty)],
    );
  });
}

export async function listReplenishmentRules(db: Database, tenantId: string): Promise<ReplenishmentRule[]> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string; variant_id: string; sku: string; pick_location_id: string; path: string; min_qty: string; max_qty: string; current: string; open_task: boolean }>(
      `SELECT r.id, r.variant_id, v.sku, r.pick_location_id, l.path, r.min_qty::text AS min_qty, r.max_qty::text AS max_qty,
              coalesce((SELECT sum(s.quantity) FROM stock_items s WHERE s.variant_id = r.variant_id AND s.location_id = r.pick_location_id), 0)::text AS current,
              EXISTS (SELECT 1 FROM warehouse_tasks k WHERE k.kind = 'replenish' AND k.status IN ('open', 'in_progress')
                        AND k.variant_id = r.variant_id AND k.to_location_id = r.pick_location_id) AS open_task
         FROM replenishment_rules r
         JOIN product_variants v ON v.tenant_id = r.tenant_id AND v.id = r.variant_id
         JOIN stock_locations l ON l.tenant_id = r.tenant_id AND l.id = r.pick_location_id
        WHERE r.is_active ORDER BY l.path, v.sku`,
    );
    return rows.map((r) => ({
      id: r.id, variantId: r.variant_id, sku: r.sku, pickLocationId: r.pick_location_id, pickPath: r.path,
      minQty: num(r.min_qty), maxQty: num(r.max_qty), current: num(r.current), low: num(r.current) <= num(r.min_qty), openTask: r.open_task,
    }));
  });
}

/**
 * يولّد مهام تعبئة لكل رف تجهيز هبط إلى حده الأدنى: الكمية = الأعلى − الحالي، من مواقع الاحتياط
 * (فعلية، غير محجورة، ليست رف التجهيز) بالأقرب انتهاءً ثم الأقدم. لا يكرر مهمة مفتوحة لنفس الرف.
 */
export async function generateReplenishmentTasks(db: Database, tenantId: string): Promise<{ created: number }> {
  const rules = (await listReplenishmentRules(db, tenantId)).filter((r) => r.low && !r.openTask);
  if (rules.length === 0) return { created: 0 };
  return withTenant(db, tenantId, async (tx) => {
    let created = 0;
    for (const r of rules) {
      let need = r.maxQty - r.current;
      const { rows: sources } = await tx.query<{ location_id: string; lot_code: string | null; quantity: string }>(
        `SELECT s.location_id, s.lot_code, s.quantity::text AS quantity
           FROM stock_items s JOIN stock_locations l ON l.tenant_id = s.tenant_id AND l.id = s.location_id
          WHERE s.variant_id = $1 AND s.location_id <> $2 AND s.quantity > 0 AND s.serial_number IS NULL
            AND NOT l.is_virtual AND NOT l.on_hold
            AND NOT EXISTS (SELECT 1 FROM stock_holds h WHERE h.released_at IS NULL AND h.variant_id = s.variant_id
                              AND (h.lot_code IS NULL OR h.lot_code IS NOT DISTINCT FROM s.lot_code)
                              AND (h.location_id IS NULL OR h.location_id = s.location_id))
            AND NOT EXISTS (SELECT 1 FROM replenishment_rules o WHERE o.variant_id = s.variant_id AND o.pick_location_id = s.location_id AND o.is_active)
          ORDER BY s.expires_on NULLS LAST, l.path`,
        [r.variantId, r.pickLocationId],
      );
      for (const s of sources) {
        if (need <= 0) break;
        const take = Math.min(need, num(s.quantity));
        await insertTask(tx, tenantId, {
          kind: "replenish",
          priority: r.current <= 0 ? 2 : 4,
          variantId: r.variantId,
          fromLocationId: s.location_id,
          toLocationId: r.pickLocationId,
          quantity: String(take),
          lotCode: s.lot_code ?? undefined,
          note: `تعبئة ${r.pickPath} إلى ${r.maxQty}`,
        });
        need -= take;
        created++;
      }
    }
    return { created };
  });
}

// ═══════════════ تحسين مواقع الأصناف (Slotting) ═══════════════

export interface SlottingMove {
  variantId: string;
  sku: string;
  name: string;
  /** سطور الصرف خلال الفترة — مقياس سرعة الحركة. */
  velocity: number;
  fromLocationId: string;
  fromPath: string;
  fromRank: number;
  toLocationId: string;
  toPath: string;
  toRank: number;
  quantity: number;
  lotCode: string | null;
}

export interface SlottingPlan {
  /** عدد مواقع الرفوف المرتبة (الرتبة 1 = الأقرب لنقطة البداية في مسار التجهيز). */
  slots: number;
  moves: SlottingMove[];
}

/**
 * الأسرع حركة إلى الرفوف الأقرب: ترتب الرفوف/الخانات بمسار التجهيز (path)، والأصناف بعدد سطور الصرف.
 * صنف سريع في النصف الخلفي يُقترح نقله إلى أقرب موقع فارغ في الثلث الأمامي. اقتراح فقط — التنفيذ مهام نقل.
 */
export async function getSlottingPlan(db: Database, tenantId: string, days = 90): Promise<SlottingPlan> {
  return withTenant(db, tenantId, async (tx) => {
    const { rows: slots } = await tx.query<{ id: string; path: string; units: string }>(
      `SELECT l.id, l.path, coalesce((SELECT sum(s.quantity) FROM stock_items s WHERE s.location_id = l.id), 0)::text AS units
         FROM stock_locations l
        WHERE l.kind IN ('shelf', 'bin') AND NOT l.on_hold AND l.is_active
          AND NOT EXISTS (SELECT 1 FROM stock_locations c WHERE c.parent_id = l.id AND c.kind IN ('shelf', 'bin'))
        ORDER BY l.path`,
    );
    // الترتيب داخل كل مستودع على حدة (لا يُقترح نقل صنف إلى مستودع آخر)
    const warehouseOf = (path: string) => path.split("/")[0] as string;
    const byWarehouse = new Map<string, typeof slots>();
    for (const s of slots) byWarehouse.set(warehouseOf(s.path), [...(byWarehouse.get(warehouseOf(s.path)) ?? []), s]);
    const rank = new Map<string, number>();
    for (const list of byWarehouse.values()) list.forEach((s, i) => rank.set(s.id, i + 1));
    const pathOf = new Map(slots.map((s) => [s.id, s.path]));
    const free = slots.filter((s) => num(s.units) === 0).map((s) => ({ id: s.id, path: s.path, rank: rank.get(s.id) as number }));
    const { rows: stock } = await tx.query<{ variant_id: string; sku: string; name: string; location_id: string; lot_code: string | null; quantity: string; velocity: string }>(
      `SELECT s.variant_id, v.sku, btrim(t.name || ' ' || coalesce(v.name, '')) AS name, s.location_id, s.lot_code, s.quantity::text AS quantity,
              (SELECT count(*) FROM stock_movements m WHERE m.variant_id = s.variant_id AND m.movement_type = 'issue'
                 AND m.occurred_at > now() - make_interval(days => $1))::text AS velocity
         FROM stock_items s
         JOIN product_variants v ON v.tenant_id = s.tenant_id AND v.id = s.variant_id
         JOIN product_templates t ON t.tenant_id = v.tenant_id AND t.id = v.template_id
         JOIN stock_locations l ON l.tenant_id = s.tenant_id AND l.id = s.location_id
        WHERE s.quantity > 0 AND s.serial_number IS NULL AND l.kind IN ('shelf', 'bin') AND NOT l.on_hold`,
      [days],
    );
    const total = slots.length;
    const moves: SlottingMove[] = [];
    const taken = new Set<string>();
    for (const s of stock.filter((x) => num(x.velocity) > 0).sort((a, b) => num(b.velocity) - num(a.velocity))) {
      const fromRank = rank.get(s.location_id);
      const fromPath = pathOf.get(s.location_id);
      if (fromRank === undefined || fromPath === undefined) continue;
      const size = byWarehouse.get(warehouseOf(fromPath))?.length ?? 0;
      const frontLimit = Math.max(1, Math.ceil(size / 3));
      if (fromRank <= Math.floor(size / 2)) continue;
      const target = free.find((f) => f.rank <= frontLimit && !taken.has(f.id) && warehouseOf(f.path) === warehouseOf(fromPath));
      if (!target) continue;
      taken.add(target.id);
      moves.push({
        variantId: s.variant_id, sku: s.sku, name: s.name, velocity: num(s.velocity),
        fromLocationId: s.location_id, fromPath, fromRank,
        toLocationId: target.id, toPath: target.path, toRank: target.rank, quantity: num(s.quantity), lotCode: s.lot_code,
      });
    }
    return { slots: total, moves };
  });
}

/** تحويل اقتراح إلى مهمة نقل (أولوية منخفضة، تُنفَّذ في وقت الفراغ). */
export async function scheduleSlottingMove(db: Database, tenantId: string, m: Pick<SlottingMove, "variantId" | "fromLocationId" | "toLocationId" | "quantity" | "lotCode">): Promise<{ id: string }> {
  return createTask(db, tenantId, {
    kind: "move",
    priority: 8,
    variantId: m.variantId,
    fromLocationId: m.fromLocationId,
    toLocationId: m.toLocationId,
    quantity: m.quantity,
    lotCode: m.lotCode ?? undefined,
    note: "تحسين موقع: صنف سريع إلى رف أقرب",
  });
}
