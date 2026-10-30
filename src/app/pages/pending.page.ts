import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { IonContent, NavController } from '@ionic/angular/standalone';

import { formatPaisa } from '../core/money';
import type { Card, Txn } from '../core/models';
import { computeTotals } from '../core/totals';
import { formatDayMonth } from '../core/dates';
import { AppStore } from '../services/app-store.service';
import { SyncService } from '../services/sync.service';
import { cardColourVar } from '../ui/bits';
import { IconComponent } from '../ui/icon.component';
import { DayPipe, PaisaPipe, PluralPipe } from '../ui/pipes';
import { TabBarComponent } from '../ui/tab-bar.component';
import { TxnRowComponent } from '../ui/txn-row.component';

interface CardGroup {
  card: Card;
  rows: Txn[];
  owedPaisa: number;
}

/** Every charge still Pending for Splitwise, across all cycles, grouped by card. */
@Component({
  selector: 'app-pending',
  standalone: true,
  imports: [IonContent, IconComponent, TxnRowComponent, TabBarComponent, PaisaPipe, DayPipe, PluralPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: 'pending.page.html',
})
export class PendingPage {
  readonly store = inject(AppStore);
  readonly sync = inject(SyncService);
  private readonly nav = inject(NavController);

  readonly pending = signal<Txn[]>([]);
  readonly colourVar = cardColourVar;
  readonly fmt = formatPaisa;

  readonly total = computed(() => computeTotals(this.pending()));
  readonly groups = computed<CardGroup[]>(() =>
    this.store
      .cards()
      .map((card) => {
        const rows = this.pending().filter((t) => t.cardId === card.id);
        return { card, rows, owedPaisa: computeTotals(rows).owedPaisa };
      })
      .filter((g) => g.rows.length > 0),
  );

  constructor() {
    effect(
      () => {
        this.store.version();
        void this.store.repo.listTxns({ status: 'pending' }).then((rows) => this.pending.set(rows));
      },
      { allowSignalWrites: true },
    );
  }

  rowSubtitle(t: Txn): string {
    return formatDayMonth(t.txnDate) + (t.owedPaisa !== t.amountPaisa ? ` · owed ${formatPaisa(t.owedPaisa)}` : '');
  }

  open(t: Txn): void {
    void this.nav.navigateForward(`/txn/${t.id}`);
  }
}
