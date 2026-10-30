import { Injectable, signal } from '@angular/core';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

import { CardKhata } from '../native/cardkhata-plugin';
import { AppStore, SETTING } from './app-store.service';

/** Re-lock after this long in the background. */
export const RELOCK_AFTER_MS = 60_000;

/**
 * App lock (PLAN.md): fingerprint or the phone's PIN on open, and again after a
 * minute in the background. Phone only — the browser build never locks.
 */
@Injectable({ providedIn: 'root' })
export class LockService {
  readonly enabled = signal(false);
  readonly locked = signal(false);
  readonly error = signal<string | null>(null);
  private pausedAt: number | null = null;

  constructor(private readonly store: AppStore) {}

  async init(): Promise<void> {
    if (!Capacitor.isNativePlatform()) {
      return;
    }
    this.enabled.set((await this.store.repo.getSetting(SETTING.appLock)) === '1');
    if (this.enabled()) {
      this.locked.set(true);
      void this.unlock();
    }
    void App.addListener('pause', () => (this.pausedAt = Date.now()));
    void App.addListener('resume', () => {
      if (this.enabled() && this.pausedAt !== null && Date.now() - this.pausedAt > RELOCK_AFTER_MS) {
        this.locked.set(true);
        void this.unlock();
      }
      this.pausedAt = null;
    });
  }

  async unlock(): Promise<void> {
    this.error.set(null);
    const res = await CardKhata.authenticate({ reason: 'Unlock to see your cards' });
    if (res.success) {
      this.locked.set(false);
    } else {
      this.error.set(res.error ?? 'Not unlocked');
    }
  }

  /** Turning the lock on or off asks for the fingerprint / PIN first. */
  async setEnabled(on: boolean): Promise<string | null> {
    if (on && !(await CardKhata.canAuthenticate()).available) {
      return 'Set up a fingerprint or screen lock PIN on the phone first.';
    }
    const res = await CardKhata.authenticate({ reason: on ? 'Turn on app lock' : 'Turn off app lock' });
    if (!res.success) {
      return res.error ?? 'Not confirmed';
    }
    await this.store.repo.setSetting(SETTING.appLock, on ? '1' : '0');
    this.enabled.set(on);
    return null;
  }
}
