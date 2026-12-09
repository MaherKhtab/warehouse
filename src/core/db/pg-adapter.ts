// محوّل node-postgres للإنتاج. الاتصال يجب أن يكون بدور عضو في warehouse_app (ليس Superuser).
import type { Pool, PoolClient } from "pg";
import type { Database, QueryResult, SqlClient } from "./types";

function wrap(client: PoolClient): SqlClient {
  return {
    async query<R>(text: string, params?: readonly unknown[]): Promise<QueryResult<R>> {
      const result = await client.query(text, params ? [...params] : undefined);
      return { rows: result.rows as R[] };
    },
  };
}

export function createPgDatabase(pool: Pool): Database {
  return {
    async transaction<T>(fn: (tx: SqlClient) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await fn(wrap(client));
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  };
}
