import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import type { OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { IonContent, NavController, ToastController } from '@ionic/angular/standalone';

import { CARD_COLOUR_NAMES, CARD_COLOURS } from '../core/models';
import type { Bank, Card, CardAccount, CardColour, CardType } from '../core/models';
import { isValidLast4 } from '../data/repo';
import { AppStore } from '../services/app-store.service';
import { SyncService } from '../services/sync.service';
import { cardColourVar } from '../ui/bits';
import { HoldConfirmComponent } from '../ui/hold-confirm.component';
import { IconComponent } from '../ui/icon.component';
import { SegmentedComponent } from '../ui/segmented.component';
import type { SegmentOption } from '../ui/segmented.component';

@Component({
  selector: 'app-card-edit',
  standalone: true,
  imports: [IonContent, IconComponent, SegmentedComponent, HoldConfirmComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: 'card-edit.page.html',
})
export class CardEditPage implements OnInit {
  private readonly store = inject(AppStore);
  private readonly sync = inject(SyncService);
  private readonly nav = inject(NavController);
  private readonly toasts = inject(ToastController);
  private readonly route = inject(ActivatedRoute);

  readonly colours = CARD_COLOURS;
  readonly colourNames = CARD_COLOUR_NAMES;
  readonly colourVar = cardColourVar;

  readonly editId = signal<number | null>(null);
  readonly holderName = signal('');
  readonly last4 = signal('');
  readonly colour = signal<CardColour>('teal');
  readonly trackSplitwise = signal(true);
  readonly banks = signal<Bank[]>([]);
  readonly accounts = signal<CardAccount[]>([]);
  readonly bankId = signal('bop');
  readonly cardType = signal<CardType>('credit');
  readonly cardTypes: readonly SegmentOption[] = [
    { value: 'credit', label: 'Credit' },
    { value: 'debit', label: 'Debit' },
  ];
  /** Join the existing account of this bank and type (a supplementary card, one limit). */
  readonly shareLimit = signal(true);
  private originalAccountId: number | null = null;
  readonly error = signal<string | null>(null);
  readonly saving = signal(false);

  readonly maskedLast4 = computed(() => this.last4().padEnd(4, '_'));
  readonly valid = computed(() => this.holderName().trim().length > 0 && isValidLast4(this.last4()));

  /** An account this card could join: same bank and type, and not the card's own (alone) account. */
  readonly sharedAccount = computed(() => {
    const match = this.accounts().find((a) => a.bankId === this.bankId() && a.type === this.cardType());
    if (!match) {
      return null;
    }
    const others = this.store.cards().filter((c) => c.cardAccountId === match.id && c.id !== this.editId());
    return others.length > 0 ? { account: match, cards: others } : null;
  });

  readonly sharedWith = computed(() => (this.sharedAccount()?.cards ?? []).map((c: Card) => c.holderName).join(', '));

  async ngOnInit(): Promise<void> {
    const [banks, accounts] = await Promise.all([this.store.repo.listBanks(), this.store.repo.listCardAccounts()]);
    this.banks.set(banks);
    this.accounts.set(accounts);
    const id = this.route.snapshot.paramMap.get('id');
    const presetLast4 = this.route.snapshot.queryParamMap.get('last4');
    if (id && id !== 'new') {
      const card = await this.store.repo.getCard(Number(id));
      if (card) {
        this.editId.set(card.id);
        this.holderName.set(card.holderName);
        this.last4.set(card.last4);
        this.colour.set(card.colour);
        this.trackSplitwise.set(card.trackSplitwise);
        const account = accounts.find((a) => a.id === card.cardAccountId);
        if (account) {
          this.originalAccountId = account.id;
          this.bankId.set(account.bankId);
          this.cardType.set(account.type);
        }
      }
    } else {
      if (presetLast4 && isValidLast4(presetLast4)) {
        this.last4.set(presetLast4);
      }
      // Suggest the first colour not used yet, so three cards look distinct.
      const used = new Set(this.store.cards().map((c) => c.colour));
      this.colour.set(CARD_COLOURS.find((c) => !used.has(c)) ?? 'teal');
    }
  }

  onLast4(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const digits = input.value.replace(/\D/g, '').slice(0, 4);
    input.value = digits;
    this.last4.set(digits);
    this.error.set(null);
  }

  close(): void {
    void this.nav.navigateBack('/home');
  }

  async save(): Promise<void> {
    if (!this.valid() || this.saving()) {
      return;
    }
    this.saving.set(true);
    try {
      const card = {
        holderName: this.holderName(),
        last4: this.last4(),
        colour: this.colour(),
        trackSplitwise: this.trackSplitwise(),
        cardAccountId: await this.accountForSave(),
      };
      const id = this.editId();
      if (id) {
        await this.store.repo.updateCard(id, card);
      } else {
        await this.store.repo.insertCard(card);
      }
      await this.store.repo.pruneEmptyCardAccounts();
      await this.sync.afterCardsChanged();
      this.close();
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : String(e));
    } finally {
      this.saving.set(false);
    }
  }

  /** Keep the card's account, join the shared one, or open a new account for this bank and type. */
  private async accountForSave(): Promise<number> {
    const current = this.accounts().find((a) => a.id === this.originalAccountId);
    const shared = this.sharedAccount();
    if (shared && this.shareLimit()) {
      return shared.account.id;
    }
    if (current && current.bankId === this.bankId() && current.type === this.cardType() && !shared) {
      return current.id;
    }
    return this.store.repo.createCardAccount(this.bankId(), this.cardType());
  }

  async remove(): Promise<void> {
    const id = this.editId();
    if (!id) {
      return;
    }
    try {
      await this.store.repo.deleteCard(id);
      await this.store.repo.pruneEmptyCardAccounts();
      await this.store.refresh();
      void this.nav.navigateRoot('/home');
    } catch (e) {
      await this.toast(e instanceof Error ? e.message : String(e));
    }
  }

  /** A short tap on "Hold to delete card". */
  async holdHint(): Promise<void> {
    await this.toast('Press and hold to delete this card');
  }

  private async toast(message: string): Promise<void> {
    const toast = await this.toasts.create({ message, duration: 3000 });
    await toast.present();
  }
}
