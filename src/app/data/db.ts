// The app talks to SQLite through this interface. On Android it is backed by
// @capacitor-community/sqlite; in the browser (ionic serve) and in unit tests by
// sql.js, so the same SQL and migrations run everywhere.

export type SqlValue = string | number | null;

export interface RunResult {
  changes: number;
  lastId: number;
}

export interface SqlDb {
  /** Run one or more statements with no parameters (schema, PRAGMA). */
  exec(sql: string): Promise<void>;
  run(sql: string, params?: readonly SqlValue[]): Promise<RunResult>;
  query<T = Record<string, SqlValue>>(sql: string, params?: readonly SqlValue[]): Promise<T[]>;
  /** Run `fn` atomically: every statement commits, or none do. Not re-entrant. */
  transaction<T>(fn: () => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export async function queryOne<T>(db: SqlDb, sql: string, params?: readonly SqlValue[]): Promise<T | null> {
  const rows = await db.query<T>(sql, params);
  return rows[0] ?? null;
}
