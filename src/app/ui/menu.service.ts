import {
  ApplicationRef,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EnvironmentInjector,
  Injectable,
  ViewChild,
  createComponent,
  inject,
  signal,
} from '@angular/core';
import type { ComponentRef } from '@angular/core';
import { Platform } from '@ionic/angular/standalone';
import type { Subscription } from 'rxjs';

import { IconComponent } from './icon.component';
import { EASE_IN, EASE_SPRING, EASE_OUT, placeMenu, reducedMotion } from './motion';

export interface MenuItem {
  text: string;
  handler?: () => void;
  destructive?: boolean;
  /** Set for a pick-one list (billing cycles): the current choice gets a check. */
  checked?: boolean;
}

export interface MenuOptions {
  /** Read by screen readers; shown as a small title when `showTitle` is set. */
  label: string;
  items: readonly MenuItem[];
  showTitle?: boolean;
}

/** The menu itself. Created and destroyed by MenuService; not used in templates. */
@Component({
  selector: 'app-menu',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ck-menu-layer">
      <button
        #scrim
        type="button"
        class="ck-menu-scrim"
        aria-label="Close menu"
        tabindex="-1"
        (click)="dismiss()"
      ></button>
      <div
        #panel
        class="ck-menu"
        role="menu"
        tabindex="-1"
        [attr.aria-label]="options().label"
        (keydown)="onKey($event)"
      >
        @if (options().showTitle) {
          <div class="ck-menu-title" aria-hidden="true">{{ options().label }}</div>
        }
        @for (item of options().items; track $index) {
          <button
            type="button"
            class="ck-menu-item"
            [class.ck-menu-danger]="item.destructive"
            [attr.role]="item.checked === undefined ? 'menuitem' : 'menuitemradio'"
            [attr.aria-checked]="item.checked === undefined ? null : item.checked"
            (click)="choose(item)"
          >
            <span>{{ item.text }}</span>
            @if (item.checked) {
              <app-icon name="check" [size]="18" [stroke]="2.5" />
            }
          </button>
        }
      </div>
    </div>
  `,
})
export class MenuComponent {
  readonly options = signal<MenuOptions>({ label: '', items: [] });
  @ViewChild('panel', { static: true }) panel!: ElementRef<HTMLElement>;
  @ViewChild('scrim', { static: true }) scrim!: ElementRef<HTMLElement>;

  /** Set by MenuService: closes the menu, then runs the chosen item. */
  onClose: (item: MenuItem | null) => void = () => undefined;
  private above = false;

  /** Measure, place next to the trigger, and grow out of its centre. */
  show(trigger: DOMRect): void {
    const panel = this.panel.nativeElement;
    const place = placeMenu(
      trigger,
      { width: panel.offsetWidth, height: panel.scrollHeight },
      { width: window.innerWidth, height: window.innerHeight },
    );
    this.above = place.above;
    Object.assign(panel.style, {
      left: `${place.left}px`,
      top: `${place.top}px`,
      maxHeight: `${place.maxHeight}px`,
      transformOrigin: `${place.originX}px ${place.originY}px`,
    });
    this.focusItem(0);
    if (reducedMotion()) {
      return;
    }
    this.scrim.nativeElement.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'linear' });
    panel.animate(
      [
        { opacity: 0, transform: 'scale(0.35)' },
        { opacity: 1, transform: 'scale(1)' },
      ],
      { duration: 340, easing: EASE_SPRING },
    );
    const lift = place.above ? 6 : -6;
    this.items().forEach((el, i) =>
      el.animate(
        [
          { opacity: 0, transform: `translateY(${lift}px)` },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 260, delay: 60 + i * 28, easing: EASE_OUT, fill: 'backwards' },
      ),
    );
  }

  /** Shrink back into the trigger. Resolves when the animation ends. */
  async hide(): Promise<void> {
    if (reducedMotion()) {
      return;
    }
    const panel = this.panel.nativeElement;
    const out = panel.animate(
      [
        { opacity: 1, transform: 'scale(1)' },
        { opacity: 0, transform: `scale(0.5) translateY(${this.above ? 4 : -4}px)` },
      ],
      { duration: 170, easing: EASE_IN, fill: 'forwards' },
    );
    this.scrim.nativeElement.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 170,
      easing: 'linear',
      fill: 'forwards',
    });
    await out.finished.catch(() => undefined);
  }

  dismiss(): void {
    this.onClose(null);
  }

  choose(item: MenuItem): void {
    this.onClose(item);
  }

  onKey(ev: KeyboardEvent): void {
    const items = this.items();
    const at = items.indexOf(document.activeElement as HTMLElement);
    const moves: Record<string, number> = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 };
    if (ev.key in moves) {
      ev.preventDefault();
      this.focusItem((moves[ev.key] + items.length) % items.length);
    } else if (ev.key === 'Escape' || ev.key === 'Tab') {
      ev.preventDefault();
      this.dismiss();
    }
  }

  private items(): HTMLElement[] {
    return Array.from(this.panel.nativeElement.querySelectorAll<HTMLElement>('.ck-menu-item'));
  }

  private focusItem(i: number): void {
    (this.items()[i] ?? this.panel.nativeElement).focus({ preventScroll: true });
  }
}

/**
 * Origin-aware menus: a small menu that grows out of the button that opened
 * it (⋮, the billing-cycle pill) instead of a sheet from the bottom edge.
 * Back button, scrim tap and Escape close it; focus returns to the button.
 */
@Injectable({ providedIn: 'root' })
export class MenuService {
  private readonly appRef = inject(ApplicationRef);
  private readonly injector = inject(EnvironmentInjector);
  private readonly platform = inject(Platform);
  private current: { ref: ComponentRef<MenuComponent>; close: (item: MenuItem | null) => Promise<void> } | null = null;

  get isOpen(): boolean {
    return this.current !== null;
  }

  async open(trigger: HTMLElement, options: MenuOptions): Promise<void> {
    await this.current?.close(null);

    const ref = createComponent(MenuComponent, { environmentInjector: this.injector });
    ref.instance.options.set(options);
    this.appRef.attachView(ref.hostView);
    (document.querySelector('ion-app') ?? document.body).appendChild(ref.location.nativeElement);
    ref.changeDetectorRef.detectChanges();

    trigger.setAttribute('aria-expanded', 'true');
    let back: Subscription | null = null;
    let closing = false;
    const close = async (item: MenuItem | null): Promise<void> => {
      if (closing) {
        return;
      }
      closing = true;
      back?.unsubscribe();
      trigger.setAttribute('aria-expanded', 'false');
      await ref.instance.hide();
      this.appRef.detachView(ref.hostView);
      ref.destroy();
      if (this.current?.ref === ref) {
        this.current = null;
      }
      if (trigger.isConnected) {
        trigger.focus({ preventScroll: true });
      }
      item?.handler?.();
    };
    ref.instance.onClose = (item) => void close(item);
    // Above Ionic's own overlays (100), below the app lock (1000).
    back = this.platform.backButton.subscribeWithPriority(150, () => void close(null));
    this.current = { ref, close };
    ref.instance.show(trigger.getBoundingClientRect());
  }

  async close(): Promise<void> {
    await this.current?.close(null);
  }
}
