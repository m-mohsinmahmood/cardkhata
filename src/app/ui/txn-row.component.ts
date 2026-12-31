import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  NgZone,
  Output,
  ViewChild,
  inject,
} from '@angular/core';
import type { AfterViewInit, OnDestroy } from '@angular/core';
import { IonItem, IonItemOption, IonItemOptions, IonItemSliding } from '@ionic/angular/standalone';

import type { SplitwiseStatus, Txn } from '../core/models';
import { CategoryIconComponent, StatusPillComponent } from './bits';
import { IconComponent } from './icon.component';
import { LongPressDirective } from './long-press.directive';
import { EASE_SPRING, reducedMotion, tiltFor } from './motion';
import { PaisaPipe } from './pipes';

/**
 * One transaction row (mockup 02). Swipe right = Added, swipe left = Personal;
 * long-press starts multi-select. While swiped, the row leans with the speed
 * of the finger (velocity tilt) and springs upright when it stops.
 */
@Component({
  selector: 'app-txn-row',
  standalone: true,
  imports: [
    IonItemSliding,
    IonItem,
    IonItemOptions,
    IonItemOption,
    IconComponent,
    CategoryIconComponent,
    StatusPillComponent,
    PaisaPipe,
    LongPressDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      ion-item {
        --padding-start: 0;
        --inner-padding-end: 0;
        --min-height: 72px;
        --background: var(--ck-surface);
        --background-activated: var(--ck-inset);
        --border-width: 0;
        --inner-border-width: 0;
      }
      .divider {
        border-top: 1px solid var(--ck-divider);
      }
      ion-item-option {
        font-family: inherit;
        font-size: 12px;
        font-weight: 700;
        text-transform: none;
        min-width: 104px;
      }
      .opt-added {
        --background: var(--ck-added-swipe);
        --color: #ffffff;
      }
      .opt-personal {
        --background: var(--ck-card-graphite);
        --color: #ffffff;
      }
    `,
  ],
  template: `
    <ion-item-sliding #sliding [disabled]="selecting || locked" [class.divider]="!first">
      <ion-item-options side="start" (ionSwipe)="swipe('added', sliding)">
        <ion-item-option class="opt-added" [expandable]="true" (click)="swipe('added', sliding)">
          <span class="flex items-center gap-2"><app-icon name="check" [stroke]="2.5" />Added</span>
        </ion-item-option>
      </ion-item-options>

      <ion-item
        [button]="true"
        [detail]="false"
        lines="none"
        (click)="tap()"
        appLongPress
        (longPress)="longPress.emit()"
      >
        <div #content class="flex w-full items-center gap-3 p-4 text-ink">
          @if (selecting) {
            <div
              class="flex h-10 w-10 flex-none items-center justify-center rounded-xl border-2 border-solid"
              [class]="selected ? 'border-accent bg-accent text-white' : 'border-line-strong text-transparent'"
              role="checkbox"
              [attr.aria-checked]="selected"
            >
              <app-icon name="check" [stroke]="2.5" />
            </div>
          } @else {
            <app-category-icon [category]="txn.category" />
          }
          <div class="flex min-w-0 flex-1 flex-col gap-1">
            <span class="truncate text-sm font-bold">{{ txn.merchantDisplay }}</span>
            <span class="truncate text-xs font-medium text-muted">{{ subtitle }}</span>
          </div>
          <div class="flex flex-col items-end gap-1">
            <span class="amount text-sm"
              >{{ txn.currency !== 'PKR' ? txn.currency + ' ' : '' }}{{ txn.amountPaisa | paisa }}</span
            >
            <app-status-pill [status]="txn.splitwiseStatus" />
          </div>
        </div>
      </ion-item>

      <ion-item-options side="end" (ionSwipe)="swipe('personal', sliding)">
        <ion-item-option class="opt-personal" [expandable]="true" (click)="swipe('personal', sliding)"
          >Personal</ion-item-option
        >
      </ion-item-options>
    </ion-item-sliding>
  `,
})
export class TxnRowComponent implements AfterViewInit, OnDestroy {
  @Input({ required: true }) txn!: Txn;
  @Input() subtitle = '';
  @Input() first = false;
  @Input() selecting = false;
  @Input() selected = false;
  /** Settled cycle: no swipe actions. */
  @Input() locked = false;
  @Output() readonly openTxn = new EventEmitter<Txn>();
  @Output() readonly status = new EventEmitter<SplitwiseStatus>();
  @Output() readonly pick = new EventEmitter<Txn>();
  @Output() readonly longPress = new EventEmitter<void>();

  @ViewChild('sliding', { read: ElementRef }) private slidingEl?: ElementRef<HTMLElement>;
  @ViewChild('content') private content?: ElementRef<HTMLElement>;
  private readonly zone = inject(NgZone);
  private last: { amount: number; t: number } | null = null;
  private settle: ReturnType<typeof setTimeout> | null = null;
  private readonly onDrag = (e: Event): void => this.tilt((e as CustomEvent<{ amount: number }>).detail.amount);

  ngAfterViewInit(): void {
    if (reducedMotion()) {
      return;
    }
    // Outside Angular: ionDrag fires every frame of a swipe.
    this.zone.runOutsideAngular(() => this.slidingEl?.nativeElement.addEventListener('ionDrag', this.onDrag));
  }

  ngOnDestroy(): void {
    this.slidingEl?.nativeElement.removeEventListener('ionDrag', this.onDrag);
    if (this.settle) {
      clearTimeout(this.settle);
    }
  }

  /** `amount` is how far Ionic has slid the row open (positive = moved left). */
  private tilt(amount: number): void {
    const el = this.content?.nativeElement;
    if (!el) {
      return;
    }
    const now = performance.now();
    const prev = this.last && now - this.last.t < 120 ? this.last : null;
    this.last = { amount, t: now };
    const velocity = prev ? -(amount - prev.amount) / Math.max(now - prev.t, 1) : 0;
    el.style.transition = 'transform 90ms linear';
    el.style.transform = `rotate(${tiltFor(velocity)}deg)`;
    if (this.settle) {
      clearTimeout(this.settle);
    }
    this.settle = setTimeout(() => {
      el.style.transition = `transform 520ms ${EASE_SPRING}`;
      el.style.transform = '';
      this.last = null;
    }, 90);
  }

  tap(): void {
    if (this.selecting) {
      this.pick.emit(this.txn);
    } else {
      this.openTxn.emit(this.txn);
    }
  }

  swipe(status: SplitwiseStatus, sliding: IonItemSliding): void {
    void sliding.close();
    if (this.txn.splitwiseStatus !== status) {
      this.status.emit(status);
    }
  }
}
