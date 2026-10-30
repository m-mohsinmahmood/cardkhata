import { Injectable, signal } from '@angular/core';
import type { ParamMap } from '@angular/router';

import type { Gap, RawSms, SplitwiseStatus, Txn } from '../core/models';
import { AppStore } from './app-store.service';

export interface GapView {
  gap: Gap;
  from: Txn;
  to: Txn;
}

/**
 * Brings data in and keeps the derived alerts current. Phase 1: reloads the
 * store. Later phases add SMS capture, the inbox scan and the gap check here.
 */
@Injectable({ providedIn: 'root' })
export class SyncService {
  readonly openGaps = signal<GapView[]>([]);
  readonly reviewMessages = signal<RawSms[]>([]);
  readonly syncing = signal(false);

  constructor(private readonly store: AppStore) {}

  async syncNow(_reason: string): Promise<void> {
    await this.store.refresh();
  }

  /** A card was added or edited. */
  async afterCardsChanged(): Promise<void> {
    await this.store.refresh();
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
    await this.store.refresh();
  }

  /** A transaction was saved from the add / edit form (query params carry its origin). */
  async afterTxnSaved(_txnId: number | null, _origin: ParamMap): Promise<void> {
    await this.store.refresh();
  }
}
