import { registerPlugin, WebPlugin } from '@capacitor/core';
import type { PermissionState, PluginListenerHandle } from '@capacitor/core';

// TypeScript face of the Kotlin plugin in
// android/app/src/main/java/com/mohsin/cardkhata/sms/CardKhataPlugin.kt.

export interface CapturedSms {
  /** Queue key (stable per message). */
  key: string;
  androidId: string | null;
  address: string | null;
  body: string;
  sentAt: number;
  receivedAt: number;
  source: 'live' | 'scan';
}

export interface NativeStatus {
  sms: PermissionState;
  notifications: PermissionState;
  batteryExempt: boolean;
  queueSize: number;
}

export interface NativeConfig {
  keyword?: string;
  reminderWeekday?: number;
  reminderHour?: number;
  remindersEnabled?: boolean;
  dbFileName?: string;
}

export interface CardKhataPlugin {
  configure(options: NativeConfig): Promise<void>;
  scanInbox(options: { since: number }): Promise<{ messages: CapturedSms[] }>;
  getQueue(): Promise<{ messages: CapturedSms[] }>;
  ackQueue(options: { keys: string[] }): Promise<void>;
  requestSms(): Promise<NativeStatus>;
  requestNotifications(): Promise<NativeStatus>;
  status(): Promise<NativeStatus>;
  openAppSettings(): Promise<void>;
  requestBatteryExemption(): Promise<void>;
  /** Launch the Splitwise app (or splitwise.com if it isn't installed); `opened` is false if nothing could open. */
  openSplitwise(): Promise<{ opened: boolean }>;
  canAuthenticate(): Promise<{ available: boolean }>;
  /** Fingerprint, or the phone's PIN / pattern. Resolves (never rejects) with success false on cancel. */
  authenticate(options: { reason?: string }): Promise<{ success: boolean; error?: string }>;
  addListener(event: 'smsCaptured', fn: (e: { queueSize: number }) => void): Promise<PluginListenerHandle>;
}

/** localStorage keys the browser fallback reads (development and e2e tests only). */
export const DEV_INBOX_KEY = 'cardkhata-dev-inbox';
export const DEV_QUEUE_KEY = 'cardkhata-dev-queue';

function readJson<T>(key: string): T[] {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '[]') as T[];
  } catch {
    return [];
  }
}

/**
 * Browser stand-in: there is no SMS in a browser, so a fake inbox and queue can
 * be placed in localStorage to exercise the whole pipeline with `ionic serve`.
 */
export class CardKhataWeb extends WebPlugin implements CardKhataPlugin {
  async configure(): Promise<void> {
    return;
  }

  async scanInbox({ since }: { since: number }): Promise<{ messages: CapturedSms[] }> {
    const inbox = readJson<Omit<CapturedSms, 'key' | 'source'>>(DEV_INBOX_KEY);
    return {
      messages: inbox
        .filter((m) => m.receivedAt >= since)
        .map((m) => ({ ...m, key: `id:${m.androidId}`, source: 'scan' as const })),
    };
  }

  async getQueue(): Promise<{ messages: CapturedSms[] }> {
    return { messages: readJson<CapturedSms>(DEV_QUEUE_KEY) };
  }

  async ackQueue({ keys }: { keys: string[] }): Promise<void> {
    const left = readJson<CapturedSms>(DEV_QUEUE_KEY).filter((m) => !keys.includes(m.key));
    localStorage.setItem(DEV_QUEUE_KEY, JSON.stringify(left));
  }

  async status(): Promise<NativeStatus> {
    return { sms: 'granted', notifications: 'granted', batteryExempt: true, queueSize: readJson(DEV_QUEUE_KEY).length };
  }

  requestSms(): Promise<NativeStatus> {
    return this.status();
  }

  requestNotifications(): Promise<NativeStatus> {
    return this.status();
  }

  async openAppSettings(): Promise<void> {
    return;
  }

  async requestBatteryExemption(): Promise<void> {
    return;
  }

  async openSplitwise(): Promise<{ opened: boolean }> {
    return { opened: false };
  }

  async canAuthenticate(): Promise<{ available: boolean }> {
    return { available: false };
  }

  async authenticate(): Promise<{ success: boolean; error?: string }> {
    return { success: true };
  }
}

export const CardKhata = registerPlugin<CardKhataPlugin>('CardKhata', {
  web: () => new CardKhataWeb(),
});
