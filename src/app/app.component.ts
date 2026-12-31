import { Component, inject } from '@angular/core';
import type { OnInit } from '@angular/core';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Router } from '@angular/router';
import { IonApp, IonRouterOutlet, NavController, Platform } from '@ionic/angular/standalone';

import { CardKhata } from './native/cardkhata-plugin';
import { IconComponent } from './ui/icon.component';
import { AppStore, SETTING } from './services/app-store.service';
import { BackupService } from './services/backup.service';
import { CloudService } from './services/cloud.service';
import { LockService } from './services/lock.service';
import { SyncService } from './services/sync.service';

function restoreRootAccessibility(): void {
  const blocking = document.querySelector(
    ':is(ion-alert, ion-action-sheet, ion-modal, ion-popover, ion-loading):not(.overlay-hidden)',
  );
  if (!blocking) {
    document.querySelector('ion-router-outlet[aria-hidden="true"]')?.removeAttribute('aria-hidden');
  }
}

@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  standalone: true,
  imports: [IonApp, IonRouterOutlet, IconComponent],
})
export class AppComponent implements OnInit {
  private readonly store = inject(AppStore);
  private readonly sync = inject(SyncService);
  private readonly nav = inject(NavController);
  private readonly backup = inject(BackupService);
  private readonly cloud = inject(CloudService);
  readonly lock = inject(LockService);
  private readonly platform = inject(Platform);
  private readonly router = inject(Router);

  constructor() {
    // Ionic hides the page from screen readers while an alert / sheet / modal is
    // open. When a toast opens while an alert is still closing, it never un-hides
    // it, leaving the whole app invisible to TalkBack. Restore it once nothing
    // blocking is open.
    for (const ev of ['ionAlertDidDismiss', 'ionActionSheetDidDismiss', 'ionModalDidDismiss', 'ionToastDidDismiss']) {
      document.addEventListener(ev, () => setTimeout(restoreRootAccessibility, 0));
    }
  }

  /**
   * Android back button. Without a listener, Capacitor walks the WebView's
   * browser history — which led back to the setup screen. With one, Ionic
   * handles it: overlays close, detail screens pop. What reaches this lowest-
   * priority handler on a top-level screen: tabs go to Home, Home leaves the
   * app (kept in the background, like other apps).
   */
  private handleBackButton(): void {
    void App.addListener('backButton', () => undefined);
    // While locked, back never reveals what's behind the lock screen.
    this.platform.backButton.subscribeWithPriority(1000, (next) => {
      if (this.lock.locked()) {
        void App.minimizeApp();
      } else {
        next();
      }
    });
    this.platform.backButton.subscribeWithPriority(-1, () => {
      const path = this.router.url.split('?')[0];
      if (['/pending', '/review', '/settings'].includes(path)) {
        void this.nav.navigateRoot('/home', { animated: false });
      } else if (path === '/home' || path === '/onboarding' || path === '/') {
        void App.minimizeApp();
      }
    });
  }

  async ngOnInit(): Promise<void> {
    // v2: account sync (does nothing until signed in, or without a cloud config).
    void this.cloud.init();
    if (!Capacitor.isNativePlatform()) {
      void this.sync.syncNow('start');
      return;
    }
    await this.lock.init();
    await this.sync.configureNative();
    this.handleBackButton();

    // Safety net 2: catch up on every return to the foreground.
    void App.addListener('resume', () => {
      void this.sync.syncNow('resume');
      this.cloud.syncSoon(0);
    });
    // Live capture while the app is open: the receiver queued it, drain now.
    void CardKhata.addListener('smsCaptured', () => void this.sync.syncNow('live'));
    // Notification taps.
    void App.addListener('appUrlOpen', ({ url }) => void this.sync.openDeepLink(url));

    if ((await this.store.repo.getSetting(SETTING.onboarded)) !== '1') {
      await this.nav.navigateRoot('/onboarding', { animated: false, replaceUrl: true });
      return;
    }
    await this.sync.syncNow('start');
    void this.backup.autoBackupIfDue().catch(() => undefined);
    const launch = await App.getLaunchUrl();
    if (launch?.url) {
      await this.sync.openDeepLink(launch.url);
    }
  }
}
