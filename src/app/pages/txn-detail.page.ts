import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import {
  ActionSheetController,
  AlertController,
  IonContent,
  ModalController,
  NavController,
} from '@ionic/angular/standalone';

import { CATEGORY_NAMES } from '../core/models';
import type { Card, Category, RawSms, Settlement, SplitwiseStatus, Txn } from '../core/models';
import { formatPaisa, halfOf, tryParseAmountToPaisa } from '../core/money';
import { AppStore } from '../services/app-store.service';
import { StatementService } from '../services/statement.service';
import { SyncService } from '../services/sync.service';
import { CategoryIconComponent, cardColourVar } from '../ui/bits';
import { IconComponent } from '../ui/icon.component';
import { MenuService } from '../ui/menu.service';
import type { MenuItem } from '../ui/menu.service';
import { DayPipe, PaisaPipe } from '../ui/pipes';
import { SmsSheetComponent } from '../ui/sms-sheet.component';

type OwedMode = 'full' | 'half' | 'custom';

@Component({
  selector: 'app-txn-detail',
  standalone: true,
  imports: [IonContent, IconComponent, CategoryIconComponent, PaisaPipe, DayPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: 'txn-detail.page.html',
})
export class TxnDetailPage {
  private readonly store = inject(AppStore);
  readonly sync = inject(SyncService);
  private readonly nav = inject(NavController);
  private readonly alerts = inject(AlertController);
  private readonly sheets = inject(ActionSheetController);
  private readonly modals = inject(ModalController);
  private readonly menus = inject(MenuService);
  private readonly txnId = Number(inject(ActivatedRoute).snapshot.paramMap.get('id'));

  readonly txn = signal<Txn | null>(null);
  readonly card = signal<Card | null>(null);
  readonly raw = signal<RawSms | null>(null);
  readonly settled = signal<Settlement | null>(null);
  private readonly statements = inject(StatementService);
  readonly statuses: { value: SplitwiseStatus; label: string }[] = [
    { value: 'pending', label: 'Pending' },
    { value: 'added', label: 'Added' },
    { value: 'personal', label: 'Personal' },
  ];
  readonly categoryNames = CATEGORY_NAMES;
  readonly colourVar = cardColourVar;

  readonly owedMode = computed<OwedMode>(() => {
    const t = this.txn();
    if (!t || t.owedPaisa === t.amountPaisa) {
      return 'full';
    }
    return t.owedPaisa === halfOf(t.amountPaisa) ? 'half' : 'custom';
  });

  readonly place = computed(() => {
    const t = this.txn();
    if (!t) {
      return '';
    }
    const where = [t.city, t.country].filter(Boolean).join(', ');
    return [CATEGORY_NAMES[t.category], where].filter(Boolean).join(' · ');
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
    const t = await repo.getTxn(this.txnId);
    this.txn.set(t);
    this.card.set(t ? await repo.getCard(t.cardId) : null);
    this.raw.set(t?.rawSmsId ? await this.sync.rawSms(t.rawSmsId) : null);
    this.settled.set(t ? await this.statements.settlementFor(t) : null);
  }

  back(): void {
    void this.nav.back();
  }

  async setStatus(status: SplitwiseStatus): Promise<void> {
    const t = this.txn();
    if (!t || t.splitwiseStatus === status) {
      return;
    }
    await this.sync.setStatus([t.id], status);
  }

  async setOwed(mode: OwedMode): Promise<void> {
    const t = this.txn();
    if (!t || this.settled()) {
      return;
    }
    if (mode === 'full' || mode === 'half') {
      await this.store.repo.updateTxn(t.id, { owedPaisa: mode === 'full' ? t.amountPaisa : halfOf(t.amountPaisa) });
      await this.store.refresh();
      return;
    }
    const alert = await this.alerts.create({
      header: 'Owed by card holder',
      message: `Out of PKR ${formatPaisa(t.amountPaisa)}`,
      inputs: [{ name: 'amount', type: 'text', value: formatPaisa(t.owedPaisa), attributes: { inputmode: 'decimal' } }],
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Save',
          handler: (data: { amount: string }) => {
            const p = tryParseAmountToPaisa(data.amount);
            if (p === null || p < 0 || Math.abs(p) > Math.abs(t.amountPaisa)) {
              return false;
            }
            void this.store.repo.updateTxn(t.id, { owedPaisa: p }).then(() => this.store.refresh());
            return true;
          },
        },
      ],
    });
    await alert.present();
  }

  async rename(): Promise<void> {
    const t = this.txn();
    if (!t) {
      return;
    }
    const alert = await this.alerts.create({
      header: 'Merchant name',
      message: `Every charge at “${t.merchantRaw}” — past and future — will show this name.`,
      inputs: [{ name: 'name', type: 'text', value: t.merchantDisplay }],
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Save',
          handler: (data: { name: string }) => {
            const name = data.name.trim();
            if (!name) {
              return false;
            }
            void this.sync.renameMerchant(t, name).then((n) => {
              if (n > 1) {
                void this.sync.toast(`Renamed ${n} charges`);
              }
            });
            return true;
          },
        },
      ],
    });
    await alert.present();
  }

  async pickCategory(): Promise<void> {
    const t = this.txn();
    if (!t) {
      return;
    }
    const categories: Category[] = ['food', 'fuel', 'pharmacy', 'fee', 'other'];
    const sheet = await this.sheets.create({
      header: `Category for every “${t.merchantDisplay}” charge`,
      buttons: [
        ...categories.map((c) => ({
          text: this.categoryNames[c],
          cssClass: c === t.category ? 'ck-sheet-selected' : undefined,
          handler: () => void this.sync.setCategory(t, c),
        })),
        { text: 'Cancel', role: 'cancel' },
      ],
    });
    await sheet.present();
  }

  async editNote(): Promise<void> {
    const t = this.txn();
    if (!t) {
      return;
    }
    const alert = await this.alerts.create({
      header: 'Note',
      inputs: [{ name: 'note', type: 'textarea', value: t.note ?? '', placeholder: 'e.g. dinner with Ali' }],
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Save',
          handler: (data: { note: string }) => {
            void this.store.repo.updateTxn(t.id, { note: data.note.trim() || null }).then(() => this.store.refresh());
          },
        },
      ],
    });
    await alert.present();
  }

  async showSms(): Promise<void> {
    const modal = await this.modals.create({
      component: SmsSheetComponent,
      componentProps: { raw: this.raw(), manual: this.txn()?.origin === 'manual' },
      breakpoints: [0, 0.6],
      initialBreakpoint: 0.6,
    });
    await modal.present();
  }

  async copyToSplitwise(t: Txn): Promise<void> {
    await this.sync.copyAndOpenSplitwise(t);
  }

  async more(trigger: HTMLElement): Promise<void> {
    const t = this.txn();
    if (!t) {
      return;
    }
    const items: MenuItem[] = [];
    if (t.origin === 'manual') {
      items.push({ text: 'Edit charge', handler: () => void this.nav.navigateForward(`/txn-edit/${t.id}`) });
      items.push({ text: 'Delete charge', destructive: true, handler: () => void this.remove(t) });
    } else {
      items.push({ text: 'Show bank SMS', handler: () => void this.showSms() });
    }
    items.push({ text: 'Copy & open Splitwise', handler: () => void this.copyToSplitwise(t) });
    await this.menus.open(trigger, { label: `${t.merchantDisplay} actions`, items });
  }

  private async remove(t: Txn): Promise<void> {
    const alert = await this.alerts.create({
      header: 'Delete this charge?',
      message: `${t.merchantDisplay} · PKR ${formatPaisa(t.amountPaisa)}`,
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Delete',
          role: 'destructive',
          handler: async () => {
            await this.sync.deleteManualTxn(t.id);
            void this.nav.back();
          },
        },
      ],
    });
    await alert.present();
  }
}
