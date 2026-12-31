import { ChangeDetectionStrategy, Component, input } from '@angular/core';

let nextId = 0;

/** Heart outline (24 × 24), used both as the clip for the liquid and as the stroke on top. */
const HEART =
  'M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z';

/**
 * Liquid heart for the "all set" moment: the heart fills with liquid from
 * the bottom while two waves roll across its surface, then pops once. With
 * reduced motion it is simply shown full.
 */
@Component({
  selector: 'app-liquid-heart',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [':host { display: inline-flex; }'],
  template: `
    <svg
      class="lh-heart"
      aria-hidden="true"
      viewBox="0 0 24 24"
      [attr.width]="size()"
      [attr.height]="size()"
      overflow="visible"
    >
      <defs>
        <clipPath [attr.id]="clipId">
          <path [attr.d]="heart" />
        </clipPath>
      </defs>
      <g [attr.clip-path]="'url(#' + clipId + ')'">
        <g class="lh-liquid">
          <path class="lh-wave lh-wave-back" fill="currentColor" opacity="0.45" [attr.d]="wave" />
          <path class="lh-wave" fill="currentColor" [attr.d]="wave" />
        </g>
      </g>
      <path
        [attr.d]="heart"
        fill="none"
        stroke="currentColor"
        stroke-width="1.6"
        stroke-linejoin="round"
        stroke-linecap="round"
      />
    </svg>
  `,
})
export class LiquidHeartComponent {
  readonly size = input(52);
  readonly heart = HEART;
  /** Four 12-unit crests from x = −12 to 36: sliding it 12 units left loops seamlessly. */
  readonly wave = 'M-12 2 q3 -1.6 6 0 t6 0 t6 0 t6 0 t6 0 t6 0 t6 0 t6 0 V26 H-12 Z';
  readonly clipId = `ck-heart-${nextId++}`;
}
