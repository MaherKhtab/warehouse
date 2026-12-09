// واجهة قاعدة بيانات دنيا يتشاركها محوّل node-postgres (الإنتاج) ومحوّل PGlite (الاختبارات والتطوير).
// كل الوصول للبيانات يمر عبر معاملة.

export interface QueryResult<R> {
  rows: R[];
}

export interface SqlClient {
  query<R = Record<string, unknown>>(text: string, params?: readonly unknown[]): Promise<QueryResult<R>>;
}

export interface Database {
  /** ينفّذ fn داخل BEGIN/COMMIT، ويعمل ROLLBACK عند أي خطأ. */
  transaction<T>(fn: (tx: SqlClient) => Promise<T>): Promise<T>;
  /**
   * إن وُجد: قاعدة مربوطة بعضوية موثّقة لهذا المتجر فقط (memberDatabase).
   * أي withTenant بمعرّف مختلف يُرفض قبل الوصول لقاعدة البيانات.
   */
  readonly boundTenantId?: string;
}
