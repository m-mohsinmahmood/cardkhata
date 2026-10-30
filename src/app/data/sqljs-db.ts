import initSqlJs from 'sql.js';
import type { Database, SqlJsStatic } from 'sql.js';

import type { RunResult, SqlDb, SqlValue } from './db';

let sqlJs: Promise<SqlJsStatic> | null = null;
let wasmBase = 'assets/sqljs/';

/** Where sql-wasm.wasm is served from (karma.conf.js serves it under /base/). */
export function setSqlJsWasmBase(base: string): void {
  wasmBase = base;
  sqlJs = null;
}

function loadSqlJs(): Promise<SqlJsStatic> {
  sqlJs ??= initSqlJs({ locateFile: (file: string) => `${wasmBase}${file}` });
  return sqlJs;
}

/**
 * sql.js adapter for the browser and unit tests. With `persistKey` the database
 * is saved to localStorage after every write (browser development only — the
 * phone uses the native SQLite adapter).
 */
export class SqlJsDb implements SqlDb {
  private inTransaction = false;

  private constructor(
    private readonly db: Database,
    private readonly persistKey: string | null,
  ) {}

  static async open(persistKey: string | null = null): Promise<SqlJsDb> {
    const SQL = await loadSqlJs();
    let db: Database | null = null;
    if (persistKey) {
      try {
        const saved = localStorage.getItem(persistKey);
        if (saved) {
          db = new SQL.Database(Uint8Array.from(atob(saved), (c) => c.charCodeAt(0)));
        }
      } catch {
        db = null;
      }
    }
    const instance = new SqlJsDb(db ?? new SQL.Database(), persistKey);
    await instance.exec('PRAGMA foreign_keys = ON;');
    return instance;
  }

  async exec(sql: string): Promise<void> {
    this.db.exec(sql);
    this.persist();
  }

  async run(sql: string, params: readonly SqlValue[] = []): Promise<RunResult> {
    this.db.run(sql, params as SqlValue[]);
    const changes = this.db.getRowsModified();
    const lastId = Number(this.db.exec('SELECT last_insert_rowid()')[0]?.values[0]?.[0] ?? 0);
    this.persist();
    return { changes, lastId };
  }

  async query<T>(sql: string, params: readonly SqlValue[] = []): Promise<T[]> {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params as SqlValue[]);
      const rows: T[] = [];
      while (stmt.step()) {
        rows.push(stmt.getAsObject() as T);
      }
      return rows;
    } finally {
      stmt.free();
    }
  }

  async transaction<T>(fn: () => Promise<T>): Promise<T> {
    if (this.inTransaction) {
      throw new Error('Nested transactions are not supported');
    }
    this.inTransaction = true;
    this.db.exec('BEGIN');
    try {
      const result = await fn();
      this.db.exec('COMMIT');
      return result;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    } finally {
      this.inTransaction = false;
      this.persist();
    }
  }

  async close(): Promise<void> {
    this.db.close();
  }

  private persist(): void {
    if (!this.persistKey || this.inTransaction) {
      return;
    }
    try {
      const bytes = this.db.export();
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      localStorage.setItem(this.persistKey, btoa(binary));
    } catch {
      // Browser storage full or blocked: the in-memory database keeps working.
    }
  }
}
