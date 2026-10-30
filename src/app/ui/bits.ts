import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import type { CardColour, Category, SplitwiseStatus } from '../core/models';
import { IconComponent } from './icon.component';

export const cardColourVar = (c: CardColour): string => `var(--ck-card-${c})`;
export const cardTintVar = (c: CardColour): string => `var(--ck-card-${c}-tint)`;
export const cardBarVar = (c: CardColour): string => `var(--ck-card-${c}-bar)`;

/** The 56×40 mini card from the Home tiles (mockup 01). */
@Component({
  selector: 'app-card-chip',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="relative h-10 w-14 flex-none rounded-lg shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]"
      [style.background]="bg()"
    >
      <div class="absolute left-2 top-2 h-2 w-3 rounded-sm bg-white/55"></div>
      <span class="amount absolute bottom-1 right-2 text-xs text-white">{{ last4() }}</span>
    </div>
  `,
})
export class CardChipComponent {
  readonly colour = input.required<CardColour>();
  readonly last4 = input.required<string>();
  readonly bg = computed(() => cardColourVar(this.colour()));
}

const STATUS_LABEL: Record<SplitwiseStatus, string> = { pending: 'Pending', added: 'Added', personal: 'Personal' };

@Component({
  selector: 'app-status-pill',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="rounded-full px-2 py-0.5 text-xs font-bold" [class]="cls()">{{ label() }}</span>`,
})
export class StatusPillComponent {
  readonly status = input.required<SplitwiseStatus>();
  readonly label = computed(() => STATUS_LABEL[this.status()]);
  readonly cls = computed(
    () =>
      ({
        pending: 'bg-pending-bg text-pending',
        added: 'bg-added-bg text-added',
        personal: 'bg-personal-bg text-personal',
      })[this.status()],
  );
}

/** Tinted square with the category icon (mockups 02 / 03). */
@Component({
  selector: 'app-category-icon',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="flex flex-none items-center justify-center"
      [class]="cls()"
      [style.width.px]="box()"
      [style.height.px]="box()"
    >
      <app-icon [name]="icon()" [size]="box() === 56 ? 28 : 20" />
    </div>
  `,
})
export class CategoryIconComponent {
  readonly category = input.required<Category>();
  readonly large = input(false);
  readonly box = computed(() => (this.large() ? 56 : 40));
  readonly icon = computed(() => this.category());
  readonly cls = computed(() => {
    const radius = this.large() ? 'rounded-2xl' : 'rounded-xl';
    const tint = {
      food: 'bg-food-bg text-food',
      fuel: 'bg-fuel-bg text-fuel',
      pharmacy: 'bg-pharmacy-bg text-pharmacy',
      fee: 'bg-other-bg text-other',
      other: 'bg-other-bg text-other',
    }[this.category()];
    return `${radius} ${tint}`;
  });
}
