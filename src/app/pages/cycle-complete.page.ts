import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import type { OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { IonContent, NavController } from '@ionic/angular/standalone';

import type { Card, Txn } from '../core/models';
import { computeTotals } from '../core/totals';
import { AppStore } from '../services/app-store.service';
import { StatementService } from '../services/statement.service';
import { SyncService } from '../services/sync.service';
import { IconComponent } from '../ui/icon.component';
import { LiquidHeartComponent } from '../ui/liquid-heart.component';
import { DayPipe, PaisaPipe } from '../ui/pipes';

/** "All set" moment when a card's Pending count reaches zero (mockup 06, with a liquid heart). */
@Component({
  selector: 'app-cycle-complete',
  standalone: true,
  imports: [IonContent, IconComponent, LiquidHeartComponent, PaisaPipe, DayPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: 'cycle-complete.page.html',
})
export class CycleCompletePage implements OnInit {
  readonly store = inject(AppStore);
  private readonly nav = inject(NavController);
  private readonly statements = inject(StatementService);
  private readonly sync = inject(SyncService);
  private readonly cardId = Number(inject(ActivatedRoute).snapshot.paramMap.get('cardId'));

  readonly card = signal<Card | null>(null);
  readonly txns = signal<Txn[]>([]);
  readonly totals = computed(() => computeTotals(this.txns()));

  async ngOnInit(): Promise<void> {
    const cycle = this.store.cycle();
    this.card.set(await this.store.repo.getCard(this.cardId));
    this.txns.set(await this.store.repo.listTxns({ cardId: this.cardId, from: cycle.start, to: cycle.end }));
  }

  close(): void {
    void this.nav.navigateRoot('/home');
  }

  async share(): Promise<void> {
    const msg = await this.statements.share(this.cardId, this.store.cycle());
    if (msg) {
      await this.sync.toast(msg);
    }
  }
}
