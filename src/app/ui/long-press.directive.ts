import { Directive, ElementRef, EventEmitter, HostListener, inject, Output } from '@angular/core';
import type { OnDestroy } from '@angular/core';

/**
 * Usage: `<ion-item appLongPress (longPress)="…">`. Emits after a 500 ms press
 * that doesn't move (so a swipe or a scroll never triggers it), and swallows the
 * click that follows so the element's own click handler doesn't also run.
 */
@Directive({ selector: '[appLongPress]', standalone: true })
export class LongPressDirective implements OnDestroy {
  @Output() readonly longPress = new EventEmitter<void>();

  private timer: ReturnType<typeof setTimeout> | null = null;
  private start: { x: number; y: number } | null = null;
  private fired = false;
  private readonly el: HTMLElement = inject(ElementRef).nativeElement;

  // Capture phase: runs before the element's own (click) listener.
  private readonly swallowClick = (e: Event): void => {
    if (this.fired) {
      e.stopImmediatePropagation();
      e.preventDefault();
      this.fired = false;
    }
  };

  constructor() {
    this.el.addEventListener('click', this.swallowClick, true);
  }

  @HostListener('pointerdown', ['$event'])
  down(e: PointerEvent): void {
    this.fired = false;
    this.start = { x: e.clientX, y: e.clientY };
    this.clear();
    this.timer = setTimeout(() => {
      this.fired = true;
      this.longPress.emit();
      navigator.vibrate?.(15);
    }, 500);
  }

  @HostListener('pointermove', ['$event'])
  move(e: PointerEvent): void {
    if (this.start && Math.hypot(e.clientX - this.start.x, e.clientY - this.start.y) > 10) {
      this.clear();
    }
  }

  @HostListener('pointerup')
  @HostListener('pointercancel')
  up(): void {
    this.clear();
  }

  @HostListener('contextmenu', ['$event'])
  menu(e: Event): void {
    e.preventDefault();
  }

  ngOnDestroy(): void {
    this.clear();
    this.el.removeEventListener('click', this.swallowClick, true);
  }

  private clear(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
