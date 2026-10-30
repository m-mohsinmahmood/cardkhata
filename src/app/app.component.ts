import { Component, inject } from '@angular/core';
import type { OnInit } from '@angular/core';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { IonApp, IonRouterOutlet, NavController } from '@ionic/angular/standalone';

import { CardKhata } from './native/cardkhata-plugin';
import { IconComponent } from './ui/icon.component';
import { AppStore, SETTING } from './services/app-store.service';
import { BackupService } from './services/backup.service';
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
  readonly lock = inject(LockService);

  constructor() {
    // Ionic hides the page from screen readers while an alert / sheet / modal is
    // open. When a toast opens while an alert is still closing, it never un-hides
    // it, leaving the whole app invisible to TalkBack. Restore it once nothing
    // blocking is open.
    for (const ev of ['ionAlertDidDismiss', 'ionActionSheetDidDismiss', 'ionModalDidDismiss', 'ionToastDidDismiss']) {
      document.addEventListener(ev, () => setTimeout(restoreRootAccessibility, 0));
    }
  }

  async ngOnInit(): Promise<void> {
    if (!Capacitor.isNativePlatform()) {
      void this.sync.syncNow('start');
      return;
    }
    await this.lock.init();
    await this.sync.configureNative();

    // Safety net 2: catch up on every return to the foreground.
    void App.addListener('resume', () => void this.sync.syncNow('resume'));
    // Live capture while the app is open: the receiver queued it, drain now.
    void CardKhata.addListener('smsCaptured', () => void this.sync.syncNow('live'));
    // Notification taps.
    void App.addListener('appUrlOpen', ({ url }) => void this.sync.openDeepLink(url));

    if ((await this.store.repo.getSetting(SETTING.onboarded)) !== '1') {
      await this.nav.navigateRoot('/onboarding', { animated: false });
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
