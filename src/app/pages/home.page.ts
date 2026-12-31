import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { IonContent, IonRefresher, IonRefresherContent, NavController } from '@ionic/angular/standalone';

import { cycleLabel } from '../core/billing-cycle';
import { AppStore } from '../services/app-store.service';
import { SyncService } from '../services/sync.service';
import { CardChipComponent, cardBarVar, cardTintVar } from '../ui/bits';
import { IconComponent } from '../ui/icon.component';
import { MenuService } from '../ui/menu.service';
import { CyclePipe, DayPipe, PaisaPipe, PluralPipe } from '../ui/pipes';
import { TabBarComponent } from '../ui/tab-bar.component';

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [
    IonContent,
    IonRefresher,
    IonRefresherContent,
    IconComponent,
    CardChipComponent,
    TabBarComponent,
    PaisaPipe,
    DayPipe,
    PluralPipe,
    CyclePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: 'home.page.html',
})
export class HomePage {
  readonly store = inject(AppStore);
  readonly sync = inject(SyncService);
  private readonly nav = inject(NavController);
  private readonly menus = inject(MenuService);

  readonly tint = cardTintVar;
  readonly bar = cardBarVar;

  readonly topGap = computed(() => this.sync.openGaps()[0] ?? null);

  async pullToRefresh(ev: Event): Promise<void> {
    await this.sync.syncNow('pull');
    await (ev.target as HTMLIonRefresherElement).complete();
  }

  async pickCycle(trigger: HTMLElement): Promise<void> {
    await this.menus.open(trigger, {
      label: 'Billing cycle',
      showTitle: true,
      items: this.store.cycles().map((c) => ({
        text: cycleLabel(c),
        checked: c.end === this.store.cycle().end,
        handler: () => this.store.selectCycle(c),
      })),
    });
  }

  openCard(id: number): void {
    void this.nav.navigateForward(`/card/${id}`);
  }

  addCard(): void {
    void this.nav.navigateForward('/card-edit/new');
  }

  openReview(): void {
    void this.nav.navigateRoot('/review', { animated: false });
  }

  progress(added: number, tracked: number): string {
    return tracked === 0 ? '0%' : `${((added / tracked) * 100).toFixed(1)}%`;
  }
}
