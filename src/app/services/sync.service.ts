import { Injectable, signal } from '@angular/core';
import type { ParamMap } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { NavController, ToastController } from '@ionic/angular/standalone';

import type { CaptureResult } from '../core/capture';
import { newTxnCount, runCapture } from '../core/capture';
import { reprocessUnknownCards } from '../core/ingest';
import type { Gap, RawSms, SplitwiseStatus, Txn } from '../core/models';
import { DEFAULT_BANK_KEYWORD } from '../core/parser';
import { CardKhata } from '../native/cardkhata-plugin';
import { AppStore, SETTING } from './app-store.service';
import { DB_NAME } from './database.service';

export interface GapView {
  gap: Gap;
  from: Txn;
  to: Txn;
}

export type SyncReason = 'start' | 'resume' | 'live' | 'pull' | 'first' | 'rescan';

/**
 * Brings SMS in and keeps derived alerts current: drains the native queue, runs
 * the inbox catch-up scan, re-files waiting messages after a card is added, and
 * answers notification taps.
 */
@Injectable({ providedIn: 'root' })
export class SyncService {
  readonly openGaps = signal<GapView[]>([]);
  readonly reviewMessages = signal<RawSms[]>([]);
  readonly syncing = signal(false);
  readonly lastResult = signal<CaptureResult | null>(null);
  readonly lastError = signal<string | null>(null);

  private inFlight: Promise<void> | null = null;

  constructor(
    private readonly store: AppStore,
    private readonly nav: NavController,
    private readonly toasts: ToastController,
  ) {}

  async keyword(): Promise<string> {
    return (await this.store.repo.getSetting(SETTING.bankKeyword)) || DEFAULT_BANK_KEYWORD;
  }

  /** Push the settings the native receiver and workers need. */
  async configureNative(): Promise<void> {
    if (!Capacitor.isNativePlatform()) {
      return;
    }
    const repo = this.store.repo;
    await CardKhata.configure({
      keyword: await this.keyword(),
      reminderWeekday: Number((await repo.getSetting(SETTING.reminderWeekday)) ?? 7),
      reminderHour: Number((await repo.getSetting(SETTING.reminderHour)) ?? 19),
      remindersEnabled: (await repo.getSetting('reminders_enabled')) !== '0',
      dbFileName: `${DB_NAME}SQLite.db`,
    });
  }

  /** Drain the native queue and (unless it's a live event) scan the inbox. Never runs twice at once. */
  syncNow(reason: SyncReason): Promise<void> {
    this.inFlight ??= this.runSync(reason).finally(() => (this.inFlight = null));
    return this.inFlight;
  }

  private async runSync(reason: SyncReason): Promise<void> {
    this.syncing.set(true);
    try {
      const status = await CardKhata.status();
      if (status.sms === 'granted') {
        if (reason === 'rescan') {
          await this.store.repo.setSetting('last_scan_at', '0');
        }
        const result = await runCapture(this.store.repo, CardKhata, {
          scan: reason !== 'live',
          keyword: await this.keyword(),
        });
        this.lastResult.set(result);
        this.lastError.set(null);
        await this.afterCapture(result);
        if (reason === 'pull' || reason === 'rescan' || reason === 'first') {
          await this.toast(this.describe(result));
        }
      } else if (reason === 'pull') {
        await this.toast('SMS access is off — open Settings → Permissions health check');
      }
    } catch (e) {
      this.lastError.set(e instanceof Error ? e.message : String(e));
      if (reason === 'pull' || reason === 'rescan') {
        await this.toast(`Couldn't read SMS: ${this.lastError()}`);
      }
    } finally {
      await this.refreshDerived();
      this.syncing.set(false);
    }
  }

  /** Hook for checks that run after new data arrives (gap check in phase 3). */
  protected async afterCapture(_result: CaptureResult): Promise<void> {
    return;
  }

  private describe(r: CaptureResult): string {
    const n = newTxnCount(r);
    const review = r.queue.review + (r.scan?.review ?? 0);
    const parts = [n === 0 ? 'No new charges' : `${n} new charge${n === 1 ? '' : 's'}`];
    if (review > 0) {
      parts.push(`${review} to review`);
    }
    return parts.join(' · ');
  }

  async refreshDerived(): Promise<void> {
    await this.store.refresh();
    const review = await this.store.repo.listOpenReview();
    this.reviewMessages.set(review);
    this.store.reviewCount.set(review.length + this.openGaps().length);
  }

  /** A card was added or edited: charges waiting for its ending become transactions. */
  async afterCardsChanged(): Promise<void> {
    await reprocessUnknownCards(this.store.repo, await this.keyword());
    await this.refreshDerived();
  }

  /** Notification tap: cardkhata://capture/<queue key> or cardkhata://pending. */
  async openDeepLink(url: string): Promise<void> {
    const m = /^cardkhata:\/\/([^/?#]+)\/?([^?#]*)/.exec(url);
    if (!m) {
      return;
    }
    if (m[1] === 'pending') {
      await this.nav.navigateRoot('/pending', { animated: false });
      return;
    }
    if (m[1] !== 'capture') {
      return;
    }
    await this.syncNow('live');
    const key = decodeURIComponent(m[2]);
    const repo = this.store.repo;
    const raw = key.startsWith('id:')
      ? await repo.findRawByAndroidId(key.slice(3))
      : key.startsWith('t:')
        ? await repo.findRawBySentAt(Number(key.split(':')[1]))
        : null;
    const txn = raw ? await repo.findTxnByRawSmsId(raw.id) : null;
    if (txn) {
      await this.nav.navigateRoot('/home', { animated: false });
      await this.nav.navigateForward(`/txn/${txn.id}`);
    } else {
      await this.nav.navigateRoot(raw ? '/review' : '/home', { animated: false });
    }
  }

  async rawSms(id: number): Promise<RawSms | null> {
    return this.store.repo.getRawSms(id);
  }

  async setStatus(ids: readonly number[], status: SplitwiseStatus): Promise<void> {
    await this.store.repo.setStatus(ids, status);
    await this.store.refresh();
  }

  /** Rename the merchant shown for this charge. */
  async renameMerchant(txn: Txn, displayName: string): Promise<void> {
    await this.store.repo.updateTxn(txn.id, { merchantDisplay: displayName });
    await this.store.refresh();
  }

  async deleteManualTxn(id: number): Promise<void> {
    await this.store.repo.deleteTxn(id);
    await this.refreshDerived();
  }

  /** A transaction was saved from the add / edit form (query params carry its origin). */
  async afterTxnSaved(_txnId: number | null, _origin: ParamMap): Promise<void> {
    await this.refreshDerived();
  }

  private async toast(message: string): Promise<void> {
    const t = await this.toasts.create({ message, duration: 2500, position: 'top' });
    await t.present();
  }
}
