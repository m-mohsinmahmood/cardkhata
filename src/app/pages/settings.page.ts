import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import type { OnDestroy, OnInit } from '@angular/core';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';
import { ActionSheetController, AlertController, IonContent, NavController } from '@ionic/angular/standalone';

import { BackupError } from '../core/backup';
import { DEFAULT_BANK_KEYWORD } from '../core/parser';
import type { MerchantAlias } from '../core/models';
import { CardKhata } from '../native/cardkhata-plugin';
import type { NativeStatus } from '../native/cardkhata-plugin';
import { AppStore, SETTING } from '../services/app-store.service';
import { BackupService } from '../services/backup.service';
import { CloudService } from '../services/cloud.service';
import { LockService } from '../services/lock.service';
import { SyncService } from '../services/sync.service';
import { IconComponent } from '../ui/icon.component';
import { TabBarComponent } from '../ui/tab-bar.component';

/** 'YYYY-MM-DD' of a Date in the phone's time zone. */
function localIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Local midnight of 'YYYY-MM-DD' in ms, or null for an invalid date. */
function startOfLocalDay(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) {
    return null;
  }
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [IonContent, IconComponent, TabBarComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: 'settings.page.html',
})
export class SettingsPage implements OnInit, OnDestroy {
  readonly store = inject(AppStore);
  readonly sync = inject(SyncService);
  readonly lock = inject(LockService);
  readonly cloud = inject(CloudService);
  private readonly backup = inject(BackupService);
  private readonly alerts = inject(AlertController);
  private readonly sheets = inject(ActionSheetController);
  private readonly nav = inject(NavController);

  readonly native = Capacitor.isNativePlatform();
  readonly weekdays = WEEKDAYS;
  readonly keyword = signal(DEFAULT_BANK_KEYWORD);
  readonly status = signal<NativeStatus | null>(null);
  readonly remindersOn = signal(true);
  readonly reminderWeekday = signal(7);
  readonly reminderHour = signal(19);
  readonly autoBackup = signal(true);
  readonly lastBackup = signal<string | null>(null);
  readonly aliases = signal<MerchantAlias[]>([]);
  readonly busy = signal(false);
  /** "Record charges from" cut-off (ms, 0 = whole inbox). */
  readonly recordFrom = signal(0);

  private resumeHandle: PluginListenerHandle | null = null;

  async ngOnInit(): Promise<void> {
    await this.load();
    if (this.native) {
      this.resumeHandle = await App.addListener('resume', () => void this.load());
    }
  }

  openAccount(): void {
    void this.nav.navigateForward('/account');
  }

  ngOnDestroy(): void {
    void this.resumeHandle?.remove();
  }

  async load(): Promise<void> {
    const repo = this.store.repo;
    const s = await repo.allSettings();
    this.keyword.set(s[SETTING.bankKeyword] || DEFAULT_BANK_KEYWORD);
    this.remindersOn.set(s['reminders_enabled'] !== '0');
    this.reminderWeekday.set(Number(s[SETTING.reminderWeekday] ?? 7));
    this.reminderHour.set(Number(s[SETTING.reminderHour] ?? 19));
    this.autoBackup.set(s[SETTING.autoBackup] !== '0');
    const last = Number(s[SETTING.lastBackupAt] ?? 0);
    this.lastBackup.set(
      last ? new Date(last).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : null,
    );
    this.aliases.set(await repo.listAliases());
    this.recordFrom.set(await this.sync.recordFrom());
    this.status.set(await CardKhata.status());
  }

  hourLabel(h: number): string {
    return `${h % 12 === 0 ? 12 : h % 12}:00 ${h < 12 ? 'am' : 'pm'}`;
  }

  // ---------- billing / SMS ----------

  async editStatementDay(): Promise<void> {
    const alert = await this.alerts.create({
      header: 'Statement day',
      message: 'Day of the month the bill closes. A cycle runs from the next day to this day.',
      inputs: [{ name: 'day', type: 'number', min: 1, max: 31, value: this.store.statementDay() }],
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Save',
          handler: (data: { day: string }) => {
            const day = Number(data.day);
            if (!Number.isInteger(day) || day < 1 || day > 31) {
              return false;
            }
            void this.store.repo.setSetting(SETTING.statementDay, String(day)).then(() => this.store.refresh());
            return true;
          },
        },
      ],
    });
    await alert.present();
  }

  async editKeyword(): Promise<void> {
    const alert = await this.alerts.create({
      header: 'Bank message keyword',
      message: 'Only SMS containing this text are read, whatever the sender. Default: “BOP Credit Card”.',
      inputs: [{ name: 'keyword', type: 'text', value: this.keyword() }],
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Save',
          handler: (data: { keyword: string }) => {
            const k = data.keyword.trim();
            if (k.length < 3) {
              return false;
            }
            void this.saveSetting(SETTING.bankKeyword, k);
            return true;
          },
        },
      ],
    });
    await alert.present();
  }

  async rescan(): Promise<void> {
    this.busy.set(true);
    try {
      await this.sync.syncNow('rescan');
    } finally {
      this.busy.set(false);
    }
  }

  recordFromLabel(ms: number): string {
    return ms > 0
      ? new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
      : 'Whole inbox';
  }

  async editRecordFrom(): Promise<void> {
    const current = this.recordFrom() > 0 ? new Date(this.recordFrom()) : new Date();
    const alert = await this.alerts.create({
      header: 'Record charges from',
      message: 'Bank SMS received before this day are never imported, even by a rescan.',
      inputs: [{ name: 'date', type: 'date', value: localIso(current) }],
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Whole inbox', handler: () => void this.saveRecordFrom(0) },
        {
          text: 'Save',
          handler: (data: { date: string }) => {
            const ms = startOfLocalDay(data.date);
            if (ms === null) {
              return false;
            }
            void this.saveRecordFrom(ms);
            return true;
          },
        },
      ],
    });
    await alert.present();
  }

  private async saveRecordFrom(ms: number): Promise<void> {
    await this.sync.setRecordFrom(ms);
    await this.load();
    await this.sync.toast(
      ms > 0
        ? `Recording charges from ${this.recordFromLabel(ms)}`
        : 'Recording the whole inbox — run "Rescan inbox" to bring older charges in',
    );
  }

  /** Delete every transaction and start recording from today (cards and settings stay). */
  async clearAll(): Promise<void> {
    const today = startOfLocalDay(localIso(new Date()))!;
    const alert = await this.alerts.create({
      header: 'Clear all transactions?',
      message:
        `Every transaction, gap, settlement and stored bank SMS will be deleted. Your cards, merchant names and ` +
        `settings stay. From now on only charges received from ${this.recordFromLabel(today)} are recorded.` +
        (this.native ? ' A backup is saved first.' : ''),
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Clear all', role: 'destructive', handler: () => void this.doClearAll(today) },
      ],
    });
    await alert.present();
  }

  private async doClearAll(fromMs: number): Promise<void> {
    this.busy.set(true);
    try {
      let place: string | null = null;
      try {
        place = await this.backup.saveSnapshot();
      } catch (e) {
        // Never delete data without the safety copy the dialog promised.
        await this.sync.toast(
          `Not cleared: the backup failed (${e instanceof Error ? e.message : String(e)}). Try Export first.`,
        );
        return;
      }
      const removed = await this.sync.clearAll(fromMs);
      await this.load();
      await this.sync.toast(
        `Cleared ${removed} transaction${removed === 1 ? '' : 's'}` + (place ? ` · backup in ${place}` : ''),
      );
    } finally {
      this.busy.set(false);
    }
  }

  fixPermissions(): void {
    void this.nav.navigateForward('/onboarding', { queryParams: { fix: 1 } });
  }

  // ---------- reminders ----------

  async toggleReminders(): Promise<void> {
    await this.saveSetting('reminders_enabled', this.remindersOn() ? '0' : '1');
  }

  async pickReminderDay(): Promise<void> {
    const sheet = await this.sheets.create({
      header: 'Weekly reminder day',
      buttons: [
        ...WEEKDAYS.map((d, i) => ({
          text: d,
          handler: () => void this.saveSetting(SETTING.reminderWeekday, String(i + 1)),
        })),
        { text: 'Cancel', role: 'cancel' },
      ],
    });
    await sheet.present();
  }

  async pickReminderHour(): Promise<void> {
    const sheet = await this.sheets.create({
      header: 'Reminder time',
      buttons: [
        ...[8, 10, 12, 15, 18, 19, 20, 21, 22].map((h) => ({
          text: this.hourLabel(h),
          handler: () => void this.saveSetting(SETTING.reminderHour, String(h)),
        })),
        { text: 'Cancel', role: 'cancel' },
      ],
    });
    await sheet.present();
  }

  // ---------- security ----------

  async toggleLock(): Promise<void> {
    const problem = await this.lock.setEnabled(!this.lock.enabled());
    if (problem) {
      await this.sync.toast(problem);
    }
  }

  // ---------- backup ----------

  async exportNow(): Promise<void> {
    this.busy.set(true);
    try {
      await this.sync.toast(await this.backup.exportAndShare());
      await this.load();
    } catch (e) {
      await this.sync.toast(`Backup failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      this.busy.set(false);
    }
  }

  async toggleAutoBackup(): Promise<void> {
    await this.saveSetting(SETTING.autoBackup, this.autoBackup() ? '0' : '1');
  }

  async restoreFile(ev: Event): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      return;
    }
    const alert = await this.alerts.create({
      header: 'Restore this backup?',
      message: `Everything in CardKhata now will be replaced by “${file.name}”.`,
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Replace',
          role: 'destructive',
          handler: () => {
            void this.backup
              .restore(file)
              .then((n) => this.sync.toast(`Restored ${n} transactions`))
              .then(() => this.load())
              .catch((e: unknown) =>
                this.sync.toast(
                  e instanceof BackupError
                    ? e.message
                    : `Restore failed: ${e instanceof Error ? e.message : String(e)}`,
                ),
              );
          },
        },
      ],
    });
    await alert.present();
  }

  private async saveSetting(key: string, value: string): Promise<void> {
    await this.store.repo.setSetting(key, value);
    await this.sync.configureNative();
    await this.load();
  }
}
