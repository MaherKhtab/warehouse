// محوّلات PGlite (PostgreSQL داخل العملية عبر WASM): للاختبارات وللتطوير المحلي بدون خادم.
// PGlite جلسة واحدة؛ لذلك يمر كل وصول عبر قفل مشترك (hub.lock) حتى لا تتداخل معاملة
// التطبيق مع استعلامات Better Auth. كل معاملة تعمل بالدور المطلوب (SET LOCAL ROLE)
// فتنطبق RLS والصلاحيات كما في الإنتاج.
import type { PGlite } from "@electric-sql/pglite";
import type { MigrationExecutor } from "../../../db/migrate";
import type { Database, QueryResult, SqlClient } from "./types";

const IDENT_RE = /^[a-z_][a-z0-9_]*$/;

function assertIdent(name: string): string {
  if (!IDENT_RE.test(name)) throw new Error(`invalid identifier: ${name}`);
  return name;
}

/** قفل غير متزامن بسيط (FIFO). */
export class AsyncLock {
  #tail: Promise<unknown> = Promise.resolve();

  run<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.#tail.then(fn, fn);
    this.#tail = result.catch(() => undefined);
    return result;
  }
}

export interface PgliteHub {
  readonly pg: PGlite;
  readonly lock: AsyncLock;
}

export function createPgliteHub(pg: PGlite): PgliteHub {
  return { pg, lock: new AsyncLock() };
}

/** Database للتطبيق: كل transaction بالدور المعطى (null = المالك، للاختبارات فقط). */
export function createPgliteDatabase(hub: PgliteHub, role: string | null): Database {
  const roleSql = role === null ? null : `SET LOCAL ROLE ${assertIdent(role)}`;
  return {
    transaction<T>(fn: (tx: SqlClient) => Promise<T>): Promise<T> {
      return hub.lock.run(() =>
        hub.pg.transaction(async (tx) => {
          if (roleSql) await tx.query(roleSql);
          return fn({
            async query<R>(text: string, params?: readonly unknown[]): Promise<QueryResult<R>> {
              const res = await tx.query<R>(text, params ? [...params] : undefined);
              return { rows: res.rows };
            },
          });
        }),
      );
    },
  };
}

interface PgLikeResult {
  command: string;
  rowCount: number;
  rows: unknown[];
}

/**
 * واجهة متوافقة مع pg.Pool كما يستخدمها PostgresDialect في Kysely (ومنه Better Auth).
 * كل استعلام يُنفَّذ في معاملة قصيرة خاصة به بالدور وsearch_path المطلوبين.
 * يُستخدم مع `transaction: false` في Better Auth لأن المعاملات متعددة الاستعلامات
 * لا يمكن عزلها على جلسة PGlite واحدة مشتركة.
 */
export function createPglitePool(hub: PgliteHub, options: { role: string | null; searchPath: string }) {
  const setup = [
    options.role === null ? null : `SET LOCAL ROLE ${assertIdent(options.role)}`,
    `SET LOCAL search_path TO ${assertIdent(options.searchPath)}`,
  ].filter((s): s is string => s !== null);

  const client = {
    processID: 1,
    query(sql: string, params?: unknown[]): Promise<PgLikeResult> {
      return hub.lock.run(() =>
        hub.pg.transaction(async (tx) => {
          for (const s of setup) await tx.query(s);
          const res = await tx.query(sql, params);
          const command = (/^\s*(\w+)/.exec(sql)?.[1] ?? "").toUpperCase();
          return { command, rowCount: res.affectedRows ?? res.rows.length, rows: res.rows };
        }),
      );
    },
    release(): void {},
  };

  return {
    connect: async () => client,
    end: async () => undefined,
  };
}

export function pgliteMigrationExecutor(pg: PGlite): MigrationExecutor {
  return {
    exec: async (sql) => {
      await pg.exec(sql);
    },
    appliedNames: async () =>
      (await pg.query<{ name: string }>("SELECT name FROM app.schema_migrations")).rows.map((r) => r.name),
  };
}
