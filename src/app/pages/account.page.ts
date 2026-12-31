import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { AlertController, IonContent, NavController } from '@ionic/angular/standalone';

import { CloudService } from '../services/cloud.service';
import { IconComponent } from '../ui/icon.component';
import { ProgressButtonComponent } from '../ui/progress-button.component';
import type { ProgressState } from '../ui/progress-button.component';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Settings → Account: sign in with an emailed code, see sync status, sign out (v2 phase 1). */
@Component({
  selector: 'app-account',
  standalone: true,
  imports: [IonContent, IconComponent, ProgressButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: 'account.page.html',
})
export class AccountPage {
  readonly cloud = inject(CloudService);
  private readonly nav = inject(NavController);
  private readonly alerts = inject(AlertController);

  readonly email = signal('');
  readonly code = signal('');
  /** The code was sent to `email`; waiting for it to be typed in. */
  readonly codeSent = signal(false);
  readonly busy = signal(false);
  /** The bottom button: folds into a spinner while busy, a check on success, shakes on error. */
  readonly progress = signal<ProgressState>('idle');
  readonly formError = signal<string | null>(null);

  readonly emailValid = computed(() => EMAIL_RE.test(this.email().trim()));
  readonly codeValid = computed(() => /^\d{6}$/.test(this.code().trim()));

  readonly status = computed(() => {
    if (this.cloud.syncing()) {
      return { label: 'Syncing…', chip: 'chip-ok' };
    }
    if (this.cloud.offline()) {
      return { label: 'Offline', chip: 'chip-bad' };
    }
    if (this.cloud.error()) {
      return { label: 'Needs attention', chip: 'chip-bad' };
    }
    return this.cloud.pending() > 0 ? { label: 'Waiting', chip: 'chip-bad' } : { label: 'Up to date', chip: 'chip-ok' };
  });

  readonly lastSync = computed(() => {
    const t = this.cloud.lastSyncAt();
    return t === null
      ? 'Not this session'
      : new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  });

  back(): void {
    void this.nav.navigateBack('/settings');
  }

  onCode(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const digits = input.value.replace(/\D/g, '').slice(0, 6);
    input.value = digits;
    this.code.set(digits);
    this.formError.set(null);
  }

  async sendCode(): Promise<void> {
    if (!this.emailValid() || this.busy()) {
      return;
    }
    await this.attempt(async () => {
      await this.cloud.sendCode(this.email());
      this.codeSent.set(true);
    });
  }

  async verify(): Promise<void> {
    if (!this.codeValid() || this.busy()) {
      return;
    }
    await this.attempt(async () => {
      await this.cloud.verifyCode(this.email(), this.code());
      this.code.set('');
      this.codeSent.set(false);
    });
  }

  changeEmail(): void {
    this.codeSent.set(false);
    this.code.set('');
    this.formError.set(null);
  }

  async signOut(): Promise<void> {
    const alert = await this.alerts.create({
      header: 'Sign out?',
      message:
        'Your cards and charges stay on this phone. Syncing stops until you sign in again with the same account.',
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Sign out', role: 'destructive', handler: () => void this.cloud.signOut() },
      ],
    });
    await alert.present();
  }

  private async attempt(fn: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.progress.set('busy');
    this.formError.set(null);
    try {
      await fn();
      this.settle('done', 900);
    } catch (e) {
      this.formError.set(e instanceof Error ? e.message : String(e));
      this.settle('error', 400);
    } finally {
      this.busy.set(false);
    }
  }

  /** Show the result briefly, then open the button back up. */
  private settle(state: ProgressState, ms: number): void {
    this.progress.set(state);
    setTimeout(() => this.progress.set('idle'), ms);
  }
}
