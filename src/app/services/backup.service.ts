import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

import { exportBackup, restoreBackup, transactionsCsv } from '../core/backup';
import { todayIso } from '../core/dates';
import { AppStore, SETTING } from './app-store.service';
import { SyncService } from './sync.service';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const FOLDER = 'CardKhata';

export interface SavedBackup {
  /** Where the files went, for the user. */
  place: string;
  uris: string[];
}

/**
 * JSON + CSV export to Documents/CardKhata (falling back to app storage), the
 * share sheet for sending it to Google Drive, a weekly automatic export on
 * open, and restore from a JSON file.
 */
@Injectable({ providedIn: 'root' })
export class BackupService {
  constructor(
    private readonly store: AppStore,
    private readonly sync: SyncService,
  ) {}

  private async files(): Promise<{ name: string; data: string; mime: string }[]> {
    const repo = this.store.repo;
    const stamp = todayIso();
    const backup = await exportBackup(repo.db);
    const csv = transactionsCsv(await repo.listTxns(), await repo.listCards());
    return [
      { name: `cardkhata-backup-${stamp}.json`, data: JSON.stringify(backup), mime: 'application/json' },
      { name: `cardkhata-transactions-${stamp}.csv`, data: csv, mime: 'text/csv' },
    ];
  }

  private async writeAll(files: { name: string; data: string }[]): Promise<SavedBackup> {
    for (const directory of [Directory.Documents, Directory.Data]) {
      try {
        const uris: string[] = [];
        for (const f of files) {
          const res = await Filesystem.writeFile({
            path: `${FOLDER}/${f.name}`,
            data: f.data,
            directory,
            encoding: Encoding.UTF8,
            recursive: true,
          });
          uris.push(res.uri);
        }
        return { place: directory === Directory.Documents ? 'Documents/CardKhata' : 'app storage', uris };
      } catch {
        // Documents not writable on this phone: try private app storage next.
      }
    }
    throw new Error('Could not write the backup files');
  }

  /** Export now and open the share sheet (save to Drive, send to yourself…). */
  async exportAndShare(): Promise<string> {
    const files = await this.files();
    if (!Capacitor.isNativePlatform()) {
      for (const f of files) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([f.data], { type: f.mime }));
        a.download = f.name;
        a.click();
        URL.revokeObjectURL(a.href);
      }
      await this.markDone();
      return 'Backup downloaded';
    }
    const saved = await this.writeAll(files);
    await this.markDone();
    try {
      await Share.share({ title: 'CardKhata backup', files: saved.uris });
    } catch {
      // Share sheet dismissed: the files are still saved.
    }
    return `Backup saved to ${saved.place}`;
  }

  /** Save a backup without opening the share sheet (e.g. before "Clear all"). */
  async saveSnapshot(): Promise<string | null> {
    if (!Capacitor.isNativePlatform()) {
      return null;
    }
    const saved = await this.writeAll(await this.files());
    await this.markDone();
    return saved.place;
  }

  /** Weekly automatic export, run on app open (PLAN.md "No backup" row). */
  async autoBackupIfDue(now = Date.now()): Promise<boolean> {
    const repo = this.store.repo;
    if (!Capacitor.isNativePlatform() || (await repo.getSetting(SETTING.autoBackup)) === '0') {
      return false;
    }
    const last = Number((await repo.getSetting(SETTING.lastBackupAt)) ?? 0);
    if (now - last < WEEK_MS || (await repo.listCards()).length === 0) {
      return false;
    }
    await this.writeAll(await this.files());
    await this.markDone(now);
    return true;
  }

  private async markDone(now = Date.now()): Promise<void> {
    await this.store.repo.setSetting(SETTING.lastBackupAt, String(now));
  }

  /** Replace all data with a backup file. Throws BackupError for a bad file. */
  async restore(file: File): Promise<number> {
    const data = JSON.parse(await file.text()) as unknown;
    const counts = await restoreBackup(this.store.repo.db, data);
    await this.sync.refreshDerived();
    await this.sync.configureNative();
    return counts.transactions;
  }
}
