import { CapacitorSQLite, SQLiteConnection } from '@capacitor-community/sqlite';
import type { SQLiteDBConnection } from '@capacitor-community/sqlite';

import type { RunResult, SqlDb, SqlValue } from './db';

/**
 * Native SQLite on Android. The file is `<name>SQLite.db` in the app's databases
 * folder; the weekly-reminder worker in the Kotlin plugin reads the same file.
 * Schema versions are ours (PRAGMA user_version), so no plugin upgrade statements.
 */
export class CapacitorDb implements SqlDb {
  private inTransaction = false;

  private constructor(private readonly conn: SQLiteDBConnection) {}

  static async open(name: string): Promise<CapacitorDb> {
    const sqlite = new SQLiteConnection(CapacitorSQLite);
    const consistent = (await sqlite.checkConnectionsConsistency()).result;
    const exists = (await sqlite.isConnection(name, false)).result;
    const conn =
      consistent && exists
        ? await sqlite.retrieveConnection(name, false)
        : await sqlite.createConnection(name, false, 'no-encryption', 1, false);
    await conn.open();
    await conn.execute('PRAGMA foreign_keys = ON;', false);
    return new CapacitorDb(conn);
  }

  async exec(sql: string): Promise<void> {
    await this.conn.execute(sql, !this.inTransaction);
  }

  async run(sql: string, params: readonly SqlValue[] = []): Promise<RunResult> {
    const res = await this.conn.run(sql, [...params], !this.inTransaction);
    return { changes: res.changes?.changes ?? 0, lastId: res.changes?.lastId ?? 0 };
  }

  async query<T>(sql: string, params: readonly SqlValue[] = []): Promise<T[]> {
    const res = await this.conn.query(sql, [...params]);
    return (res.values ?? []) as T[];
  }

  async transaction<T>(fn: () => Promise<T>): Promise<T> {
    if (this.inTransaction) {
      throw new Error('Nested transactions are not supported');
    }
    this.inTransaction = true;
    await this.conn.beginTransaction();
    try {
      const result = await fn();
      await this.conn.commitTransaction();
      return result;
    } catch (e) {
      await this.conn.rollbackTransaction();
      throw e;
    } finally {
      this.inTransaction = false;
    }
  }

  async close(): Promise<void> {
    await this.conn.close();
  }
}
