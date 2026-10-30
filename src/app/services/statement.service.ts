import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Clipboard } from '@capacitor/clipboard';
import { Share } from '@capacitor/share';

import type { Cycle } from '../core/billing-cycle';
import { cycleForDate } from '../core/billing-cycle';
import type { Settlement, Txn } from '../core/models';
import { buildStatement } from '../core/statement';
import { computeTotals } from '../core/totals';
import { AppStore } from './app-store.service';

/** Share statement and settle cycle (phase 4). */
@Injectable({ providedIn: 'root' })
export class StatementService {
  constructor(private readonly store: AppStore) {}

  async text(cardId: number, cycle: Cycle): Promise<string> {
    const repo = this.store.repo;
    const card = (await repo.getCard(cardId))!;
    const txns = await repo.listTxns({ cardId, from: cycle.start, to: cycle.end });
    return buildStatement(card, cycle, txns, await repo.getSettlement(cardId, cycle.end));
  }

  /** Share sheet on the phone (pick WhatsApp); clipboard in the browser. Returns a message for a toast, if any. */
  async share(cardId: number, cycle: Cycle): Promise<string | null> {
    const text = await this.text(cardId, cycle);
    if (Capacitor.isNativePlatform()) {
      try {
        await Share.share({ title: 'Card statement', text, dialogTitle: 'Share statement' });
      } catch {
        // Share sheet dismissed.
      }
      return null;
    }
    await Clipboard.write({ string: text });
    return 'Statement copied — paste it into WhatsApp';
  }

  async owedFor(cardId: number, cycle: Cycle): Promise<number> {
    return computeTotals(await this.store.repo.listTxns({ cardId, from: cycle.start, to: cycle.end })).owedPaisa;
  }

  /** A settled cycle is locked: statuses and owed amounts can't change until it's unsettled. */
  async settlementFor(txn: Pick<Txn, 'cardId' | 'txnDate'>): Promise<Settlement | null> {
    const cycle = cycleForDate(txn.txnDate, this.store.statementDay());
    return this.store.repo.getSettlement(txn.cardId, cycle.end);
  }

  async lockedIds(ids: readonly number[]): Promise<Set<number>> {
    const locked = new Set<number>();
    for (const id of ids) {
      const t = await this.store.repo.getTxn(id);
      if (t && (await this.settlementFor(t))) {
        locked.add(id);
      }
    }
    return locked;
  }
}
