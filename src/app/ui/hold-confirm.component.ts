import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  NgZone,
  Output,
  inject,
  input,
} from '@angular/core';
import type { OnDestroy } from '@angular/core';

import { EASE_OUT, reducedMotion } from './motion';

/**
 * Hold to confirm, for actions that can't be undone:
 * `<button appHoldConfirm (confirmed)="…" (hint)="…">`. Pressing fills the
 * button from the left; letting go early drains it back. Holding Enter or
 * Space works the same; with TalkBack, double-tap and hold. A short tap emits
 * `hint` so the screen can explain what to do.
 */
@Component({
  // An attribute on a native <button> keeps its role, name, focus and form behaviour.
  // eslint-disable-next-line @angular-eslint/component-selector
  selector: 'button[appHoldConfirm]',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'hold',
    '(pointerdown)': 'start($event)',
    '(pointerup)': 'cancel()',
    '(pointerleave)': 'cancel()',
    '(pointercancel)': 'cancel()',
    '(keydown)': 'keyDown($event)',
    '(keyup)': 'keyUp($event)',
    '(click)': 'click($event)',
    '(contextmenu)': '$event.preventDefault()',
  },
  template: `<span class="hold-fill" aria-hidden="true"></span><ng-content />`,
})
export class HoldConfirmComponent implements OnDestroy {
  /** How long to hold, in ms. */
  readonly holdMs = input(1500);
  @Output() readonly confirmed = new EventEmitter<void>();
  @Output() readonly hint = new EventEmitter<void>();

  private readonly el: HTMLButtonElement = inject(ElementRef).nativeElement;
  private readonly zone = inject(NgZone);
  private fill: Animation | null = null;
  private holding = false;
  /** Swallow the click that follows a completed hold. */
  private done = false;

  start(e?: PointerEvent): void {
    if (this.el.disabled || this.holding || (e && e.button !== 0)) {
      return;
    }
    this.holding = true;
    this.done = false;
    const bar = this.bar();
    this.fill?.cancel();
    this.fill = bar.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], {
      duration: this.holdMs(),
      easing: 'cubic-bezier(0.4, 0, 0.6, 1)',
      fill: 'forwards',
    });
    const anim = this.fill;
    anim.onfinish = () => {
      if (anim.playbackRate < 0 || anim !== this.fill) {
        return;
      }
      this.zone.run(() => this.complete());
    };
  }

  cancel(): void {
    if (!this.holding || this.done) {
      return;
    }
    this.holding = false;
    const anim = this.fill;
    if (!anim) {
      return;
    }
    // Drain back three times faster than it filled.
    anim.updatePlaybackRate(-3);
    anim.onfinish = () => anim.cancel();
  }

  keyDown(e: KeyboardEvent): void {
    if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
      e.preventDefault();
      this.start();
    }
  }

  keyUp(e: KeyboardEvent): void {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const short = this.holding && !this.done;
      this.cancel();
      if (short) {
        this.hint.emit();
      }
    }
  }

  click(e: MouseEvent): void {
    // Keyboard presses are handled by keyDown / keyUp (e.detail is 0 for those).
    if (this.done || e.detail === 0) {
      this.done = false;
      return;
    }
    this.hint.emit();
    this.nudge();
  }

  ngOnDestroy(): void {
    this.fill?.cancel();
  }

  private complete(): void {
    this.holding = false;
    this.done = true;
    navigator.vibrate?.(30);
    if (!reducedMotion()) {
      this.el.animate([{ transform: 'scale(1)' }, { transform: 'scale(0.97)' }, { transform: 'scale(1)' }], {
        duration: 260,
        easing: EASE_OUT,
      });
    }
    this.confirmed.emit();
    // Empty the bar once the action has had a moment to show its result.
    setTimeout(() => this.fill?.cancel(), 600);
  }

  /** A short tap: a quick peek at the fill says "hold me". */
  private nudge(): void {
    if (reducedMotion()) {
      return;
    }
    this.bar().animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(0.14)' }, { transform: 'scaleX(0)' }], {
      duration: 420,
      easing: EASE_OUT,
    });
  }

  private bar(): HTMLElement {
    return this.el.querySelector<HTMLElement>(':scope > .hold-fill')!;
  }
}
