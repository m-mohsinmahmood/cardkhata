import { Injectable, signal } from '@angular/core';
import type { ParamMap } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { AlertController, NavController, ToastController } from '@ionic/angular/standalone';

import { App } from '@capacitor/app';
import { Clipboard } from '@capacitor/clipboard';

import { isInCycle } from '../core/billing-cycle';
import type { CaptureResult } from '../core/capture';
import { newTxnCount, runCapture } from '../core/capture';
import { formatDayMonth } from '../core/dates';
import { findChainGaps } from '../core/gap-check';
import { reprocessUnknownCards } from '../core/ingest';
import type { Category, Gap, GapResolution, RawSms, SplitwiseStatus, Txn } from '../core/models';
import { formatPaisa } from '../core/money';
import { DEFAULT_BANK_KEYWORD } from '../core/parser';
import { CardKhata } from '../native/cardkhata-plugin';
import { AppStore, SETTING } from './app-store.service';
import { DB_NAME } from './database.service';
import { StatementService } from './statement.service';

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

  /** Transaction copied for Splitwise; on return to the app we ask "Added it?". */
  private awaitingSplitwise: number | null = null;

  constructor(
    private readonly store: AppStore,
    private readonly nav: NavController,
    private readonly toasts: ToastController,
    private readonly alerts: AlertController,
    private readonly statements: StatementService,
  ) {
    void App.addListener('resume', () => void this.askAddedToSplitwise());
  }

  async keyword(): Promise<string> {
    return (await this.store.repo.getSetting(SETTING.bankKeyword)) || DEFAULT_BANK_KEYWORD;
  }

  /** "Record charges from" cut-off in ms (0 = the whole inbox). */
  async recordFrom(): Promise<number> {
    return Number((await this.store.repo.getSetting(SETTING.recordFrom)) ?? 0) || 0;
  }

  async setRecordFrom(ms: number): Promise<void> {
    await this.store.repo.setSetting(SETTING.recordFrom, String(ms));
  }

  /**
   * Start fresh: delete all transactions, gaps, settlements and stored SMS,
   * keep cards / merchant names / settings, and record only charges received
   * from `fromMs` on — so a later inbox rescan can't bring the old ones back.
   */
  async clearAll(fromMs: number): Promise<number> {
    await this.setRecordFrom(fromMs);
    const removed = await this.store.repo.clearActivity();
    await this.refreshDerived();
    return removed;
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
          recordFrom: await this.recordFrom(),
        });
        this.lastResult.set(result);
        this.lastError.set(null);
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

  private describe(r: CaptureResult): string {
    const n = newTxnCount(r);
    const review = r.queue.review + (r.scan?.review ?? 0);
    const parts = [n === 0 ? 'No new charges' : `${n} new charge${n === 1 ? '' : 's'}`];
    if (review > 0) {
      parts.push(`${review} to review`);
    }
    return parts.join(' · ');
  }

  /** Re-run the remaining-limit chain check, then reload everything screens show. */
  async refreshDerived(): Promise<void> {
    const repo = this.store.repo;
    await repo.syncGaps(findChainGaps(await repo.listChain()));
    const open = (await repo.listGaps()).filter((g) => g.direction === 'missing' && g.resolution === 'open');
    const views: GapView[] = [];
    for (const gap of open) {
      const [from, to] = await Promise.all([repo.getTxn(gap.fromTxnId), repo.getTxn(gap.toTxnId)]);
      if (from && to) {
        views.push({ gap, from, to });
      }
    }
    this.openGaps.set(views);
    const review = await repo.listOpenReview();
    this.reviewMessages.set(review);
    this.store.reviewCount.set(review.length + views.length);
    await this.store.refresh();
  }

  async resolveGap(gapId: number, resolution: GapResolution, txnId: number | null = null): Promise<void> {
    await this.store.repo.resolveGap(gapId, resolution, txnId);
    await this.refreshDerived();
  }

  async dismissReview(rawId: number): Promise<void> {
    await this.store.repo.setReviewState(rawId, 'dismissed');
    await this.refreshDerived();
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

  async setStatus(requested: readonly number[], status: SplitwiseStatus): Promise<void> {
    const repo = this.store.repo;
    // A settled cycle is locked (PLAN.md "Settle cycle").
    const locked = await this.statements.lockedIds(requested);
    const ids = requested.filter((id) => !locked.has(id));
    if (locked.size > 0) {
      await this.toast('That cycle is settled — unsettle it on the card to change statuses');
    }
    if (ids.length === 0) {
      await this.store.refresh();
      return;
    }
    const cycle = this.store.cycle();
    const touched = await Promise.all(ids.map((id) => repo.getTxn(id)));
    const cardIds = [
      ...new Set(touched.filter((t): t is Txn => !!t && isInCycle(t.txnDate, cycle)).map((t) => t.cardId)),
    ];
    const pendingBefore = new Map<number, number>();
    for (const cardId of cardIds) {
      pendingBefore.set(
        cardId,
        (await repo.listTxns({ cardId, from: cycle.start, to: cycle.end, status: 'pending' })).length,
      );
    }
    await repo.setStatus(ids, status);
    await this.store.refresh();
    if (status !== 'added') {
      return;
    }
    // A card's Pending count just reached zero this cycle: mark the moment.
    for (const cardId of cardIds) {
      const left = await repo.listTxns({ cardId, from: cycle.start, to: cycle.end, status: 'pending' });
      if ((pendingBefore.get(cardId) ?? 0) > 0 && left.length === 0) {
        await this.cycleDone(cardId);
        return;
      }
    }
  }

  /** "All set" screen — refused while any gap or review item is open (PLAN.md). */
  private async cycleDone(cardId: number): Promise<void> {
    const open = this.openGaps().length + this.reviewMessages().length;
    if (open > 0) {
      const card = await this.store.repo.getCard(cardId);
      await this.toast(
        `${card?.holderName ?? 'Card'} is all in Splitwise — but ${open} review item${open === 1 ? '' : 's'} still open`,
      );
      return;
    }
    await this.nav.navigateForward(`/cycle-complete/${cardId}`);
  }

  /** Copies "Smash Burgers · 2,981.40 · 29 Oct" and opens the Splitwise app. */
  async copyAndOpenSplitwise(txn: Txn): Promise<void> {
    const shared = txn.owedPaisa !== txn.amountPaisa ? ` (owed ${formatPaisa(txn.owedPaisa)})` : '';
    const text = `${txn.merchantDisplay} · ${formatPaisa(txn.amountPaisa)}${shared} · ${formatDayMonth(txn.txnDate)}`;
    await Clipboard.write({ string: text });
    this.awaitingSplitwise = txn.id;
    const opened = Capacitor.isNativePlatform() ? (await CardKhata.openSplitwise()).opened : false;
    if (!opened) {
      await this.toast(`Copied “${text}”`);
      if (!Capacitor.isNativePlatform()) {
        await this.askAddedToSplitwise();
      }
    }
  }

  private async askAddedToSplitwise(): Promise<void> {
    const id = this.awaitingSplitwise;
    this.awaitingSplitwise = null;
    if (id === null) {
      return;
    }
    const txn = await this.store.repo.getTxn(id);
    if (!txn || txn.splitwiseStatus === 'added') {
      return;
    }
    const alert = await this.alerts.create({
      header: 'Added it?',
      message: `${txn.merchantDisplay} · ${formatPaisa(txn.amountPaisa)}`,
      buttons: [
        { text: 'Not yet', role: 'cancel' },
        { text: 'Yes, mark Added', handler: () => void this.setStatus([id], 'added') },
      ],
    });
    await alert.present();
  }

  /**
   * Rename a merchant. The name is remembered for its bank text, so every
   * existing and future charge there shows it too (PLAN.md "Merchant aliases").
   */
  async renameMerchant(txn: Txn, displayName: string, category: Category | null = null): Promise<number> {
    const alias = await this.store.repo.getAlias(txn.merchantRaw);
    const changed = await this.store.repo.setAlias(txn.merchantRaw, displayName, category ?? alias?.category ?? null);
    await this.store.refresh();
    return changed;
  }

  async setCategory(txn: Txn, category: Category): Promise<void> {
    await this.store.repo.setAlias(txn.merchantRaw, txn.merchantDisplay, category);
    await this.store.refresh();
  }

  async deleteManualTxn(id: number): Promise<void> {
    await this.store.repo.reopenGapsResolvedBy(id);
    await this.store.repo.deleteTxn(id);
    await this.refreshDerived();
  }

  /**
   * A transaction was saved from the add / edit form. Query params say where the
   * form was opened from: a gap (`gapId`, `kind=fee`) or a review message (`rawSmsId`).
   */
  async afterTxnSaved(txnId: number | null, origin: ParamMap): Promise<void> {
    const repo = this.store.repo;
    const gapId = Number(origin.get('gapId'));
    const rawSmsId = Number(origin.get('rawSmsId'));
    if (txnId !== null && gapId > 0) {
      await repo.resolveGap(gapId, origin.get('kind') === 'fee' ? 'fee' : 'manual_txn', txnId);
    }
    if (txnId !== null && rawSmsId > 0) {
      await repo.linkRawToTxn(txnId, rawSmsId);
      await repo.setReviewState(rawSmsId, 'resolved');
    }
    await this.refreshDerived();
  }

  async toast(message: string): Promise<void> {
    const t = await this.toasts.create({ message, duration: 2500, position: 'top' });
    await t.present();
  }
}
