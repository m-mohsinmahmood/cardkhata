import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export type ProgressState = 'idle' | 'busy' | 'done' | 'error';

/**
 * Button to progress: `<button class="btn-primary" [appProgress]="state">`.
 * While busy the button folds into a circle with a spinner, on success it
 * turns green with a drawn check, on error it shakes and opens back up. The
 * label stays in the DOM, so the button's accessible name never changes.
 */
@Component({
  // An attribute on a native <button> keeps its role, name, focus and form behaviour.
  // eslint-disable-next-line @angular-eslint/component-selector
  selector: 'button[appProgress]',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'pb',
    '[class.pb-busy]': "appProgress() === 'busy'",
    '[class.pb-done]': "appProgress() === 'done'",
    '[class.pb-error]': "appProgress() === 'error'",
    '[attr.aria-busy]': "appProgress() === 'busy'",
  },
  template: `
    <span class="pb-label"><ng-content /></span>
    <span class="pb-spinner" aria-hidden="true"></span>
    <svg
      class="pb-check"
      aria-hidden="true"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2.5"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  `,
})
export class ProgressButtonComponent {
  readonly appProgress = input<ProgressState>('idle');
}
