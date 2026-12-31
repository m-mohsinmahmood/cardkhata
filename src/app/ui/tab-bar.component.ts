import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { NavController } from '@ionic/angular/standalone';

import { AppStore } from '../services/app-store.service';
import { IconComponent } from './icon.component';
import { MagneticDirective } from './magnetic.directive';

export type Tab = 'home' | 'pending' | 'review' | 'settings';

/** Bottom navigation from mockup 01: Home · Pending · + · Review · Settings. */
@Component({
  selector: 'app-tab-bar',
  standalone: true,
  imports: [IconComponent, MagneticDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      nav {
        background: var(--ck-nav-bg);
        backdrop-filter: blur(16px);
        -webkit-backdrop-filter: blur(16px);
        border-top: 1px solid var(--ck-nav-border);
        padding-bottom: env(safe-area-inset-bottom);
      }
      .badge {
        position: absolute;
        top: -4px;
        right: -12px;
        min-width: 16px;
        height: 16px;
        padding: 0 4px;
        border-radius: 999px;
        color: #fff;
        font-size: 12px;
        font-weight: 700;
        line-height: 16px;
        text-align: center;
      }
    `,
  ],
  template: `
    <nav
      aria-label="Main"
      class="grid grid-cols-5 items-start pt-2"
      [style.height]="'calc(80px + env(safe-area-inset-bottom))'"
    >
      <button
        class="tab"
        [class]="cls('home')"
        (click)="go('home')"
        [attr.aria-current]="active() === 'home' ? 'page' : null"
      >
        <app-icon name="home" [size]="22" />Home
      </button>
      <button
        class="tab"
        [class]="cls('pending')"
        (click)="go('pending')"
        [attr.aria-current]="active() === 'pending' ? 'page' : null"
      >
        <span class="relative flex">
          <app-icon name="clock" [size]="22" />
          @if (store.pendingCount() > 0) {
            <span class="badge bg-pending-badge">{{ store.pendingCount() }}</span>
          }
        </span>
        Pending
      </button>
      <button
        appMagnetic
        aria-label="Add a transaction"
        class="-mt-6 flex h-14 w-14 items-center justify-center justify-self-center rounded-full bg-accent text-white shadow-fab"
        (click)="add()"
      >
        <app-icon name="plus" [size]="24" [stroke]="2.5" />
      </button>
      <button
        class="tab"
        [class]="cls('review')"
        (click)="go('review')"
        [attr.aria-current]="active() === 'review' ? 'page' : null"
      >
        <span class="relative flex">
          <app-icon name="inbox" [size]="22" />
          @if (store.reviewCount() > 0) {
            <span class="badge bg-alert-badge">{{ store.reviewCount() }}</span>
          }
        </span>
        Review
      </button>
      <button
        class="tab"
        [class]="cls('settings')"
        (click)="go('settings')"
        [attr.aria-current]="active() === 'settings' ? 'page' : null"
      >
        <app-icon name="sliders" [size]="22" />Settings
      </button>
    </nav>
  `,
})
export class TabBarComponent {
  readonly active = input.required<Tab>();
  /** Card to preselect when + is tapped from Card detail. */
  readonly cardId = input<number | null>(null);
  readonly store = inject(AppStore);
  private readonly nav = inject(NavController);

  cls(tab: Tab): string {
    const base = 'flex h-12 flex-col items-center justify-center gap-1 text-xs';
    return this.active() === tab ? `${base} font-bold text-accent-text` : `${base} font-medium text-muted`;
  }

  go(tab: Tab): void {
    if (tab !== this.active()) {
      void this.nav.navigateRoot(`/${tab}`, { animated: false });
    }
  }

  add(): void {
    const cardId = this.cardId();
    void this.nav.navigateForward('/txn-edit/new', cardId ? { queryParams: { cardId } } : {});
  }
}
