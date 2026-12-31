import { Directive, ElementRef, NgZone, inject } from '@angular/core';
import type { OnDestroy, OnInit } from '@angular/core';

import { EASE_SPRING, magneticOffset, reducedMotion } from './motion';

const RADIUS = 72;

/**
 * Magnetic button: while a finger rests on the button and slides, the button
 * (and, a little more, its icon) leans toward it, then springs back on
 * release. With a mouse, it is pulled toward the pointer as it comes near.
 * Listeners run outside Angular so a moving pointer never triggers change
 * detection.
 */
@Directive({ selector: '[appMagnetic]', standalone: true })
export class MagneticDirective implements OnInit, OnDestroy {
  private readonly el: HTMLElement = inject(ElementRef).nativeElement;
  private readonly zone = inject(NgZone);
  private pressed = false;
  private readonly cleanups: (() => void)[] = [];

  ngOnInit(): void {
    if (reducedMotion()) {
      return;
    }
    this.zone.runOutsideAngular(() => {
      this.listen(this.el, 'pointerdown', (e) => {
        this.pressed = true;
        this.follow(e, 0.94);
      });
      this.listen(this.el, 'pointermove', (e) => {
        if (this.pressed) {
          this.follow(e, 0.94);
        }
      });
      for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const) {
        this.listen(this.el, type, () => {
          this.pressed = false;
          this.release();
        });
      }
      if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
        this.listen(window, 'pointermove', (e) => {
          if (!this.pressed) {
            this.follow(e, 1);
          }
        });
      }
    });
  }

  ngOnDestroy(): void {
    this.cleanups.forEach((off) => off());
  }

  private follow(e: PointerEvent, scale: number): void {
    const r = this.el.getBoundingClientRect();
    const { x, y } = magneticOffset(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2), RADIUS);
    this.apply(x, y, scale, 'transform 120ms ease-out');
  }

  private release(): void {
    this.apply(0, 0, 1, `transform 520ms ${EASE_SPRING}`);
  }

  private apply(x: number, y: number, scale: number, transition: string): void {
    this.el.style.transition = transition;
    this.el.style.transform = x || y || scale !== 1 ? `translate(${x}px, ${y}px) scale(${scale})` : '';
    const inner = this.el.firstElementChild as HTMLElement | null;
    if (inner) {
      inner.style.transition = transition;
      inner.style.transform = x || y ? `translate(${x * 0.5}px, ${y * 0.5}px)` : '';
    }
  }

  private listen<K extends keyof HTMLElementEventMap & keyof WindowEventMap>(
    target: HTMLElement | Window,
    type: K,
    fn: (e: PointerEvent) => void,
  ): void {
    const handler = (e: Event): void => fn(e as PointerEvent);
    target.addEventListener(type, handler, { passive: true });
    this.cleanups.push(() => target.removeEventListener(type, handler));
  }
}
