import { ChangeDetectionStrategy, Component, EventEmitter, Output, computed, input } from '@angular/core';

export interface SegmentOption {
  value: string;
  label: string;
}

/**
 * Segmented control whose white pill glides to the chosen option (tab pill
 * glide). `kind` sets the semantics: tabs that filter a list, or radios in a
 * form. `shape` matches mockup 02 (pill) or mockup 05 (box).
 */
@Component({
  selector: 'app-segmented',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      [attr.role]="kind() === 'tab' ? 'tablist' : 'radiogroup'"
      [attr.aria-label]="label()"
      class="relative grid gap-1 bg-segment p-1"
      [class]="shape() === 'pill' ? 'rounded-full' : 'rounded-xl'"
      [style.grid-template-columns]="'repeat(' + options().length + ', minmax(0, 1fr))'"
    >
      @if (index() >= 0) {
        <span
          aria-hidden="true"
          class="glide-pill"
          [class]="shape() === 'pill' ? 'rounded-full' : 'rounded-lg'"
          [style.width]="pillWidth()"
          [style.transform]="'translateX(calc(' + index() + ' * (100% + 4px)))'"
        ></span>
      }
      @for (o of options(); track o.value) {
        <button
          type="button"
          [attr.role]="kind()"
          [attr.aria-selected]="kind() === 'tab' ? o.value === value() : null"
          [attr.aria-checked]="kind() === 'radio' ? o.value === value() : null"
          class="relative h-11 text-sm transition-colors"
          [class]="
            (shape() === 'pill' ? 'rounded-full ' : 'rounded-lg ') +
            (o.value === value() ? 'font-bold text-ink' : 'font-medium text-subtle')
          "
          (click)="choose(o.value)"
        >
          {{ o.label }}
        </button>
      }
    </div>
  `,
})
export class SegmentedComponent {
  readonly options = input.required<readonly SegmentOption[]>();
  readonly value = input.required<string>();
  readonly label = input.required<string>();
  readonly kind = input<'tab' | 'radio'>('tab');
  readonly shape = input<'pill' | 'box'>('pill');
  @Output() readonly valueChange = new EventEmitter<string>();

  readonly index = computed(() => this.options().findIndex((o) => o.value === this.value()));
  /** One column: the inner width minus the 4 px gaps, split evenly. */
  readonly pillWidth = computed(() => {
    const n = this.options().length;
    return `calc((100% - 8px - ${(n - 1) * 4}px) / ${n})`;
  });

  choose(value: string): void {
    if (value !== this.value()) {
      this.valueChange.emit(value);
    }
  }
}
