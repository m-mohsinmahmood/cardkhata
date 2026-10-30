import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { AlertController, IonContent, NavController } from '@ionic/angular/standalone';

import type { RawSms } from '../core/models';
import { formatMoney } from '../core/money';
import { AppStore } from '../services/app-store.service';
import { SyncService } from '../services/sync.service';
import type { GapView } from '../services/sync.service';
import { cardColourVar } from '../ui/bits';
import { IconComponent } from '../ui/icon.component';
import { DayPipe, PaisaPipe } from '../ui/pipes';
import { TabBarComponent } from '../ui/tab-bar.component';

/** Review inbox (mockup 04): gap alerts and bank messages the parser couldn't place. */
@Component({
  selector: 'app-review',
  standalone: true,
  imports: [IonContent, IconComponent, TabBarComponent, PaisaPipe, DayPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: 'review.page.html',
})
export class ReviewPage {
  readonly sync = inject(SyncService);
  readonly store = inject(AppStore);
  private readonly nav = inject(NavController);
  private readonly alerts = inject(AlertController);

  readonly total = computed(() => this.sync.openGaps().length + this.sync.reviewMessages().length);

  dot(cardId: number): string {
    const card = this.store.cards().find((c) => c.id === cardId);
    return cardColourVar(card?.colour ?? 'graphite');
  }

  hasCard(last4: string | null): boolean {
    return !!last4 && this.store.cards().some((c) => c.last4 === last4);
  }

  addMissing(v: GapView): void {
    void this.nav.navigateForward('/txn-edit/new', {
      queryParams: {
        gapId: v.gap.id,
        amount: v.gap.amountPaisa,
        date: v.to.txnDate,
        title: 'Add missing charge',
        hint: `${formatMoney(v.gap.amountPaisa)} left the limit between ${v.from.merchantDisplay} and ${v.to.merchantDisplay}. Which card was it on?`,
      },
    });
  }

  addFee(v: GapView): void {
    void this.nav.navigateForward('/txn-edit/new', {
      queryParams: {
        gapId: v.gap.id,
        kind: 'fee',
        amount: v.gap.amountPaisa,
        date: v.to.txnDate,
        merchant: 'Bank fee',
        category: 'fee',
        title: 'Add bank fee',
        hint: 'Fees and taxes appear on the statement, not in SMS. Put it on the card the bank charged.',
      },
    });
  }

  async dismissGap(v: GapView): Promise<void> {
    const alert = await this.alerts.create({
      header: 'Dismiss this gap?',
      message: `${formatMoney(v.gap.amountPaisa)} will no longer be flagged.`,
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Dismiss', handler: () => void this.sync.resolveGap(v.gap.id, 'dismissed') },
      ],
    });
    await alert.present();
  }

  createCard(m: RawSms): void {
    void this.nav.navigateForward('/card-edit/new', { queryParams: { last4: m.reviewLast4 } });
  }

  makeTxn(m: RawSms): void {
    const card = this.store.cards().find((c) => c.last4 === m.reviewLast4);
    void this.nav.navigateForward('/txn-edit/new', {
      queryParams: {
        rawSmsId: m.id,
        cardId: card?.id,
        amount: m.reviewAmountPaisa ?? undefined,
        title: 'Add from message',
        hint: m.body,
      },
    });
  }

  async dismissMessage(m: RawSms): Promise<void> {
    await this.sync.dismissReview(m.id);
  }
}
