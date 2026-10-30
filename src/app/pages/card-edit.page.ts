import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import type { OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { AlertController, IonContent, NavController, ToastController } from '@ionic/angular/standalone';

import { CARD_COLOUR_NAMES, CARD_COLOURS } from '../core/models';
import type { CardColour } from '../core/models';
import { isValidLast4 } from '../data/repo';
import { AppStore } from '../services/app-store.service';
import { SyncService } from '../services/sync.service';
import { cardColourVar } from '../ui/bits';
import { IconComponent } from '../ui/icon.component';

@Component({
  selector: 'app-card-edit',
  standalone: true,
  imports: [IonContent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: 'card-edit.page.html',
})
export class CardEditPage implements OnInit {
  private readonly store = inject(AppStore);
  private readonly sync = inject(SyncService);
  private readonly nav = inject(NavController);
  private readonly alerts = inject(AlertController);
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
  readonly error = signal<string | null>(null);
  readonly saving = signal(false);

  readonly maskedLast4 = computed(() => this.last4().padEnd(4, '_'));
  readonly valid = computed(() => this.holderName().trim().length > 0 && isValidLast4(this.last4()));

  async ngOnInit(): Promise<void> {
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
    const card = {
      holderName: this.holderName(),
      last4: this.last4(),
      colour: this.colour(),
      trackSplitwise: this.trackSplitwise(),
    };
    try {
      const id = this.editId();
      if (id) {
        await this.store.repo.updateCard(id, card);
      } else {
        await this.store.repo.insertCard(card);
      }
      await this.sync.afterCardsChanged();
      this.close();
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : String(e));
    } finally {
      this.saving.set(false);
    }
  }

  async remove(): Promise<void> {
    const id = this.editId();
    if (!id) {
      return;
    }
    const alert = await this.alerts.create({
      header: 'Delete card?',
      message: `Card ending ${this.last4()} will be removed.`,
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Delete',
          role: 'destructive',
          handler: async () => {
            try {
              await this.store.repo.deleteCard(id);
              await this.store.refresh();
              void this.nav.navigateRoot('/home');
            } catch (e) {
              const toast = await this.toasts.create({
                message: e instanceof Error ? e.message : String(e),
                duration: 3000,
              });
              await toast.present();
            }
          },
        },
      ],
    });
    await alert.present();
  }
}
