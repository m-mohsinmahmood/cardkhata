import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { AlertController, IonContent, NavController } from '@ionic/angular/standalone';

import { CATEGORY_NAMES } from '../core/models';
import { todayIso } from '../core/dates';
import type { Card, Settlement, SplitwiseStatus, Txn } from '../core/models';
import { formatMoney, formatPaisa, tryParseAmountToPaisa } from '../core/money';
import { settlementDifference } from '../core/statement';
import { computeTotals } from '../core/totals';
import { AppStore } from '../services/app-store.service';
import { StatementService } from '../services/statement.service';
import { SyncService } from '../services/sync.service';
import { cardColourVar } from '../ui/bits';
import { IconComponent } from '../ui/icon.component';
import { MagneticDirective } from '../ui/magnetic.directive';
import { MenuService } from '../ui/menu.service';
import { SegmentedComponent } from '../ui/segmented.component';
import type { SegmentOption } from '../ui/segmented.component';
import { CyclePipe, DayPipe, PaisaPipe } from '../ui/pipes';
import { TxnRowComponent } from '../ui/txn-row.component';

type Filter = 'all' | 'pending' | 'added';

export interface DayGroup {
  date: string;
  rows: Txn[];
}

export function groupByDate(rows: readonly Txn[]): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const t of rows) {
    const last = groups[groups.length - 1];
    if (last && last.date === t.txnDate) {
      last.rows.push(t);
    } else {
      groups.push({ date: t.txnDate, rows: [t] });
    }
  }
  return groups;
}

/** Second line of a transaction row: "Shared · owed 695.71" or "Pharmacy · Lahore". */
export function rowSubtitle(t: Txn, formatOwed: (p: number) => string): string {
  if (t.splitwiseStatus !== 'personal' && t.owedPaisa !== t.amountPaisa) {
    return `Shared · owed ${formatOwed(t.owedPaisa)}`;
  }
  return [CATEGORY_NAMES[t.category], t.city].filter(Boolean).join(' · ');
}

@Component({
  selector: 'app-card-detail',
  standalone: true,
  imports: [
    IonContent,
    IconComponent,
    TxnRowComponent,
    SegmentedComponent,
    MagneticDirective,
    PaisaPipe,
    DayPipe,
    CyclePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: 'card-detail.page.html',
})
export class CardDetailPage {
  readonly store = inject(AppStore);
  private readonly sync = inject(SyncService);
  private readonly nav = inject(NavController);
  private readonly menus = inject(MenuService);
  @ViewChild('searchInput') private searchInput?: ElementRef<HTMLInputElement>;
  private readonly cardId = Number(inject(ActivatedRoute).snapshot.paramMap.get('id'));

  readonly card = signal<Card | null>(null);
  readonly txns = signal<Txn[]>([]);
  /** False until the first load: the skeleton shows meanwhile. */
  readonly loaded = signal(false);
  readonly filter = signal<Filter>('all');
  readonly query = signal('');
  readonly searching = signal(false);
  readonly fmt = formatPaisa;
  readonly settlement = signal<Settlement | null>(null);
  readonly settlementDiff = computed(() => {
    const st = this.settlement();
    return st ? settlementDifference(st) : 0;
  });
  private readonly statements = inject(StatementService);
  private readonly alerts = inject(AlertController);
  readonly selecting = signal(false);
  readonly selected = signal<ReadonlySet<number>>(new Set());
  readonly emptyText = computed(() =>
    this.query()
      ? `No merchant matches “${this.query()}”.`
      : this.filter() === 'all'
        ? 'No charges on this card this cycle.'
        : 'Nothing here.',
  );

  readonly totals = computed(() => computeTotals(this.txns()));
  readonly visible = computed(() => {
    const f = this.filter();
    const q = this.query().trim().toLowerCase();
    return this.txns().filter(
      (t) =>
        (f === 'all' || t.splitwiseStatus === f) &&
        (!q || t.merchantDisplay.toLowerCase().includes(q) || t.merchantRaw.toLowerCase().includes(q)),
    );
  });
  readonly groups = computed(() => groupByDate(this.visible()));
  readonly filters = computed<SegmentOption[]>(() =>
    (['all', 'pending', 'added'] as const).map((f) => ({
      value: f,
      label: `${f === 'all' ? 'All' : f === 'pending' ? 'Pending' : 'Added'} ${this.count(f)}`,
    })),
  );
  readonly heroBg = computed(() => {
    const c = this.card();
    return c ? cardColourVar(c.colour) : 'var(--ck-card-graphite)';
  });

  constructor() {
    effect(
      () => {
        this.store.version();
        void this.load();
      },
      { allowSignalWrites: true },
    );
  }

  async load(): Promise<void> {
    const repo = this.store.repo;
    const cycle = this.store.cycle();
    const [card, txns] = await Promise.all([
      repo.getCard(this.cardId),
      repo.listTxns({ cardId: this.cardId, from: cycle.start, to: cycle.end }),
    ]);
    this.card.set(card);
    this.txns.set(txns);
    this.settlement.set(await repo.getSettlement(this.cardId, cycle.end));
    this.loaded.set(true);
  }

  count(status: SplitwiseStatus | 'all'): number {
    return status === 'all' ? this.txns().length : this.txns().filter((t) => t.splitwiseStatus === status).length;
  }

  subtitle(t: Txn, fmt: (p: number) => string): string {
    return rowSubtitle(t, fmt);
  }

  back(): void {
    void this.nav.navigateBack('/home');
  }

  open(t: Txn): void {
    void this.nav.navigateForward(`/txn/${t.id}`);
  }

  async options(trigger: HTMLElement): Promise<void> {
    await this.menus.open(trigger, {
      label: `${this.card()?.holderName ?? 'Card'} options`,
      items: [
        this.settlement()
          ? { text: 'Unsettle this cycle', handler: () => void this.unsettle() }
          : { text: 'Settle this cycle', handler: () => void this.settle() },
        { text: 'Share cycle statement', handler: () => void this.share() },
        { text: 'Edit card', handler: () => void this.nav.navigateForward(`/card-edit/${this.cardId}`) },
      ],
    });
  }

  async setStatus(ids: number[], status: SplitwiseStatus): Promise<void> {
    await this.sync.setStatus(ids, status);
  }

  startSelect(id: number): void {
    this.selecting.set(true);
    this.selected.set(new Set([id]));
  }

  toggle(id: number): void {
    const next = new Set(this.selected());
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    this.selected.set(next);
  }

  async bulk(status: SplitwiseStatus): Promise<void> {
    const ids = [...this.selected()];
    this.endSelect();
    await this.sync.setStatus(ids, status);
  }

  endSelect(): void {
    this.selecting.set(false);
    this.selected.set(new Set());
  }

  async share(): Promise<void> {
    const msg = await this.statements.share(this.cardId, this.store.cycle());
    if (msg) {
      await this.sync.toast(msg);
    }
  }

  /** Record what the holder paid for this cycle; the cycle then locks. */
  async settle(): Promise<void> {
    const owed = this.totals().owedPaisa;
    const alert = await this.alerts.create({
      header: 'Settle this cycle',
      message: `Owed by ${this.card()?.holderName}: ${formatMoney(owed)}. How much did you receive?`,
      inputs: [
        {
          name: 'amount',
          type: 'text',
          value: formatPaisa(owed),
          attributes: { inputmode: 'decimal' },
          placeholder: 'Amount received',
        },
        { name: 'date', type: 'date', value: todayIso() },
      ],
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Settle',
          handler: (data: { amount: string; date: string }) => {
            const received = tryParseAmountToPaisa(data.amount);
            if (received === null || received < 0 || !data.date) {
              return false;
            }
            void this.saveSettlement(owed, received, data.date);
            return true;
          },
        },
      ],
    });
    await alert.present();
  }

  private async saveSettlement(owed: number, received: number, date: string): Promise<void> {
    await this.store.repo.settle(this.cardId, this.store.cycle().end, owed, received, date);
    const diff = received - owed;
    await this.sync.toast(
      diff === 0
        ? 'Settled — matches what was owed'
        : `Settled — ${diff > 0 ? 'over' : 'short'} by ${formatMoney(Math.abs(diff))}`,
    );
    await this.store.refresh();
  }

  async unsettle(): Promise<void> {
    await this.store.repo.unsettle(this.cardId, this.store.cycle().end);
    await this.store.refresh();
  }

  add(): void {
    void this.nav.navigateForward('/txn-edit/new', { queryParams: { cardId: this.cardId } });
  }

  openSearch(): void {
    this.searching.set(true);
    // The field is inert until this change renders; focus it right after.
    setTimeout(() => this.searchInput?.nativeElement.focus(), 0);
  }

  closeSearch(): void {
    this.searching.set(false);
    this.query.set('');
    this.searchInput?.nativeElement.blur();
  }
}
