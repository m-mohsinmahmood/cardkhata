import { Component, inject } from '@angular/core';
import type { OnInit } from '@angular/core';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { IonApp, IonRouterOutlet, NavController } from '@ionic/angular/standalone';

import { CardKhata } from './native/cardkhata-plugin';
import { AppStore, SETTING } from './services/app-store.service';
import { SyncService } from './services/sync.service';

@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  standalone: true,
  imports: [IonApp, IonRouterOutlet],
})
export class AppComponent implements OnInit {
  private readonly store = inject(AppStore);
  private readonly sync = inject(SyncService);
  private readonly nav = inject(NavController);

  async ngOnInit(): Promise<void> {
    if (!Capacitor.isNativePlatform()) {
      void this.sync.syncNow('start');
      return;
    }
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
    const launch = await App.getLaunchUrl();
    if (launch?.url) {
      await this.sync.openDeepLink(launch.url);
    }
  }
}
