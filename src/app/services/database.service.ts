import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';

import { CapacitorDb } from '../data/capacitor-db';
import type { SqlDb } from '../data/db';
import { migrate } from '../data/migrations';
import { Repo } from '../data/repo';
import { SqlJsDb } from '../data/sqljs-db';

/** Native SQLite file is `cardkhataSQLite.db`; the Kotlin reminder worker reads it by this name. */
export const DB_NAME = 'cardkhata';

@Injectable({ providedIn: 'root' })
export class DatabaseService {
  private repoInstance: Repo | null = null;
  private opening: Promise<Repo> | null = null;

  get repo(): Repo {
    if (!this.repoInstance) {
      throw new Error('Database not opened yet');
    }
    return this.repoInstance;
  }

  open(): Promise<Repo> {
    this.opening ??= this.openOnce();
    return this.opening;
  }

  private async openOnce(): Promise<Repo> {
    const db: SqlDb = Capacitor.isNativePlatform()
      ? await CapacitorDb.open(DB_NAME)
      : await SqlJsDb.open('cardkhata-browser-db');
    await migrate(db);
    this.repoInstance = new Repo(db);
    return this.repoInstance;
  }
}
