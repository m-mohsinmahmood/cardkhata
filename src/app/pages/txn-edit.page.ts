import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import type { OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { IonContent, NavController } from '@ionic/angular/standalone';

import { todayIso } from '../core/dates';
import { newManualTxn } from '../core/manual';
import { guessCategory, titleCase } from '../core/merchant';
import { CATEGORY_NAMES } from '../core/models';
import type { Category, Txn } from '../core/models';
import { formatPaisa, tryParseAmountToPaisa } from '../core/money';
import { AppStore } from '../services/app-store.service';
import { SyncService } from '../services/sync.service';
import { cardColourVar } from '../ui/bits';
import { IconComponent } from '../ui/icon.component';

const CATEGORIES: Category[] = ['food', 'fuel', 'pharmacy', 'fee', 'other'];

@Component({
  selector: 'app-txn-edit',
  standalone: true,
  imports: [IonContent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: 'txn-edit.page.html',
})
export class TxnEditPage implements OnInit {
  readonly store = inject(AppStore);
  private readonly sync = inject(SyncService);
  private readonly nav = inject(NavController);
  private readonly route = inject(ActivatedRoute);

  readonly categories = CATEGORIES;
  readonly categoryNames = CATEGORY_NAMES;
  readonly colourVar = cardColourVar;

  readonly editing = signal<Txn | null>(null);
  readonly cardId = signal<number | null>(null);
  readonly amountText = signal('');
  readonly merchant = signal('');
  readonly txnDate = signal(todayIso());
  readonly category = signal<Category | null>(null);
  readonly note = signal('');
  readonly saving = signal(false);
  readonly title = signal('Add charge');
  readonly hint = signal<string | null>(null);

  readonly amountPaisa = computed(() => {
    const p = tryParseAmountToPaisa(this.amountText());
    return p !== null && p !== 0 ? p : null;
  });
  readonly effectiveCategory = computed<Category>(() => this.category() ?? guessCategory(this.merchant()));
  readonly valid = computed(
    () =>
      this.cardId() !== null && this.amountPaisa() !== null && this.merchant().trim().length > 0 && !!this.txnDate(),
  );

  async ngOnInit(): Promise<void> {
    const id = this.route.snapshot.paramMap.get('id');
    const q = this.route.snapshot.queryParamMap;
    if (id && id !== 'new') {
      const t = await this.store.repo.getTxn(Number(id));
      if (t) {
        this.editing.set(t);
        this.title.set('Edit charge');
        this.cardId.set(t.cardId);
        this.amountText.set(formatPaisa(t.amountPaisa));
        this.merchant.set(t.merchantDisplay);
        this.txnDate.set(t.txnDate);
        this.category.set(t.category);
        this.note.set(t.note ?? '');
      }
      return;
    }
    const cards = this.store.cards();
    const presetCard = Number(q.get('cardId'));
    this.cardId.set(cards.find((c) => c.id === presetCard)?.id ?? (cards.length === 1 ? cards[0].id : null));
    const amount = Number(q.get('amount'));
    if (Number.isInteger(amount) && amount > 0) {
      this.amountText.set(formatPaisa(amount));
    }
    if (q.get('date')) {
      this.txnDate.set(q.get('date')!);
    }
    if (q.get('merchant')) {
      this.merchant.set(q.get('merchant')!);
    }
    if (q.get('category')) {
      this.category.set(q.get('category') as Category);
    }
    if (q.get('title')) {
      this.title.set(q.get('title')!);
    }
    this.hint.set(q.get('hint'));
  }

  close(): void {
    void this.nav.back();
  }

  async save(): Promise<void> {
    const cardId = this.cardId();
    const amountPaisa = this.amountPaisa();
    if (!this.valid() || this.saving() || cardId === null || amountPaisa === null) {
      return;
    }
    this.saving.set(true);
    try {
      const repo = this.store.repo;
      const card = (await repo.getCard(cardId))!;
      const existing = this.editing();
      if (existing) {
        const owedWasFull = existing.owedPaisa === existing.amountPaisa;
        await repo.updateTxn(existing.id, {
          cardId: card.id,
          last4: card.last4,
          amountPaisa,
          owedPaisa: owedWasFull ? amountPaisa : Math.min(existing.owedPaisa, amountPaisa),
          merchantDisplay: titleCase(this.merchant()),
          category: this.effectiveCategory(),
          txnDate: this.txnDate(),
          note: this.note().trim() || null,
        });
        await this.sync.afterTxnSaved(existing.id, this.route.snapshot.queryParamMap);
      } else {
        const id = await repo.insertTxn(
          newManualTxn(
            card,
            {
              amountPaisa,
              merchant: this.merchant(),
              txnDate: this.txnDate(),
              category: this.effectiveCategory(),
              note: this.note().trim() || null,
            },
            Date.now(),
          ),
        );
        await this.sync.afterTxnSaved(id, this.route.snapshot.queryParamMap);
      }
      this.close();
    } finally {
      this.saving.set(false);
    }
  }
}
