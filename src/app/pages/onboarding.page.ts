import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import type { OnDestroy, OnInit } from '@angular/core';
import { App } from '@capacitor/app';
import type { PluginListenerHandle } from '@capacitor/core';
import { ActivatedRoute } from '@angular/router';
import { IonContent, NavController } from '@ionic/angular/standalone';

import { CardKhata } from '../native/cardkhata-plugin';
import type { NativeStatus } from '../native/cardkhata-plugin';
import { AppStore, SETTING } from '../services/app-store.service';
import { SyncService } from '../services/sync.service';
import { IconComponent } from '../ui/icon.component';

/**
 * First-run setup (PLAN.md "Android gotchas"): SMS permission — including the
 * "Allow restricted settings" unlock sideloaded apps need — notifications,
 * battery exemption and Samsung's sleeping-apps list, then the user's cards.
 */
@Component({
  selector: 'app-onboarding',
  standalone: true,
  imports: [IonContent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: 'onboarding.page.html',
})
export class OnboardingPage implements OnInit, OnDestroy {
  readonly store = inject(AppStore);
  private readonly sync = inject(SyncService);
  private readonly nav = inject(NavController);
  /** Opened from Settings → "Fix in setup": finish returns there, no re-import. */
  readonly fixing = inject(ActivatedRoute).snapshot.queryParamMap.get('fix') === '1';

  readonly status = signal<NativeStatus | null>(null);
  /** The system dialog refused (restricted settings) — show the unlock steps. */
  readonly smsBlocked = signal(false);
  readonly samsungOpen = signal(false);
  readonly finishing = signal(false);
  readonly cardEndings = computed(() =>
    this.store
      .cards()
      .map((c) => c.last4)
      .join(', '),
  );

  private resumeHandle: PluginListenerHandle | null = null;

  async ngOnInit(): Promise<void> {
    await this.refresh();
    // Coming back from the Settings app: re-check what was granted.
    this.resumeHandle = await App.addListener('resume', () => void this.refresh());
  }

  ngOnDestroy(): void {
    void this.resumeHandle?.remove();
  }

  async refresh(): Promise<void> {
    this.status.set(await CardKhata.status());
  }

  async allowSms(): Promise<void> {
    const s = await CardKhata.requestSms();
    this.status.set(s);
    // On a sideloaded app Android 13+ refuses silently; the user must unlock first.
    this.smsBlocked.set(s.sms !== 'granted');
  }

  async allowNotifications(): Promise<void> {
    this.status.set(await CardKhata.requestNotifications());
  }

  async openAppSettings(): Promise<void> {
    await CardKhata.openAppSettings();
  }

  async batteryExemption(): Promise<void> {
    await CardKhata.requestBatteryExemption();
  }

  addCard(): void {
    void this.nav.navigateForward('/card-edit/new');
  }

  async finish(): Promise<void> {
    this.finishing.set(true);
    try {
      if (this.fixing) {
        await this.nav.navigateRoot('/settings', { animated: false, replaceUrl: true });
        await this.sync.syncNow('resume');
        return;
      }
      await this.store.repo.setSetting(SETTING.onboarded, '1');
      // replaceUrl: the setup screen must not stay in history behind Home.
      await this.nav.navigateRoot('/home', { animated: false, replaceUrl: true });
      // First launch: the whole inbox, so past cycles come in too.
      await this.sync.syncNow('first');
    } finally {
      this.finishing.set(false);
    }
  }
}
