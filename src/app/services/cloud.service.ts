import { effect, Injectable, signal } from '@angular/core';

import { queryOne } from '../data/db';
import type { SqlValue } from '../data/db';
import { SyncAccountMismatchError, SyncEngine, syncOwner } from '../sync/engine';
import type { CloudConfig, CloudSession } from '../sync/supabase';
import { CloudError, isCloudConfig, SupabaseAuth, SupabaseTransport } from '../sync/supabase';
import { SyncAuthError, SyncUnavailableError } from '../sync/transport';
import { AppStore } from './app-store.service';

/** Supabase URL + anon key; gitignored, see src/assets/cloud-config.example.json. */
const CONFIG_URL = 'assets/cloud-config.json';
/** Sync this long after the last local change, so a burst of edits goes up together. */
const DEBOUNCE_MS = 3_000;
/** Refresh the session this long before it expires. */
const REFRESH_MARGIN_MS = 60_000;

type Row = Record<string, SqlValue>;

/**
 * Account and cloud sync (v2 phase 1). Optional: without a cloud config, or
 * signed out, the app works exactly as v1 — offline, on this phone only.
 */
@Injectable({ providedIn: 'root' })
export class CloudService {
  /** The build has a Supabase project configured. */
  readonly available = signal(false);
  readonly email = signal<string | null>(null);
  readonly signedIn = signal(false);
  readonly syncing = signal(false);
  readonly lastSyncAt = signal<number | null>(null);
  /** Local changes not on the server yet. */
  readonly pending = signal(0);
  readonly offline = signal(typeof navigator !== 'undefined' && navigator.onLine === false);
  readonly error = signal<string | null>(null);

  private config: CloudConfig | null = null;
  private session: CloudSession | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight: Promise<void> | null = null;
  private started = false;

  constructor(private readonly store: AppStore) {
    // Every local write ends in store.refresh(); push soon after, when there is something to push.
    effect(() => {
      this.store.version();
      if (this.started && this.signedIn()) {
        void this.updatePending().then((n) => n > 0 && this.syncSoon());
      }
    });
  }

  private get db() {
    return this.store.repo.db;
  }

  async init(): Promise<void> {
    if (this.started) {
      return;
    }
    this.started = true;
    this.config = await loadConfig();
    this.available.set(this.config !== null);
    this.session = await this.loadSession();
    this.signedIn.set(this.session !== null);
    this.email.set(this.session?.email ?? null);
    await this.updatePending();
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        this.offline.set(false);
        this.syncSoon(0);
      });
      window.addEventListener('offline', () => this.offline.set(true));
    }
    this.syncSoon(0);
  }

  // ---------- sign-in ----------

  private auth(): SupabaseAuth {
    if (!this.config) {
      throw new CloudError('Cloud sync is not set up in this build.', 0);
    }
    return new SupabaseAuth(this.config);
  }

  async sendCode(email: string): Promise<void> {
    await this.auth().sendCode(email.trim().toLowerCase());
  }

  async verifyCode(email: string, code: string): Promise<void> {
    const session = await this.auth().verifyCode(email.trim().toLowerCase(), code.trim());
    const owner = await syncOwner(this.db);
    if (owner !== null && owner !== session.userId) {
      await this.auth().signOut(session.accessToken);
      throw new SyncAccountMismatchError();
    }
    await this.saveSession(session);
    this.error.set(null);
    await this.syncNow();
  }

  /** Stop syncing on this phone. Local data stays; signing in again with the same account resumes. */
  async signOut(): Promise<void> {
    const s = this.session;
    await this.db.run('DELETE FROM cloud_session');
    this.session = null;
    this.signedIn.set(false);
    this.email.set(null);
    this.error.set(null);
    if (s && this.config) {
      await this.auth().signOut(s.accessToken);
    }
  }

  // ---------- sync ----------

  syncSoon(delay = DEBOUNCE_MS): void {
    if (this.timer) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.syncNow();
    }, delay);
  }

  /** Push local changes and pull the server's. Never runs twice at once; never throws. */
  syncNow(): Promise<void> {
    this.inFlight ??= this.run().finally(() => (this.inFlight = null));
    return this.inFlight;
  }

  private async run(): Promise<void> {
    const config = this.config;
    if (!config || !this.session) {
      return;
    }
    this.syncing.set(true);
    try {
      const transport = new SupabaseTransport(config, this.session.userId, () => this.accessToken());
      const report = await new SyncEngine(this.db, transport).sync(this.session.userId);
      this.lastSyncAt.set(Date.now());
      this.offline.set(false);
      this.error.set(null);
      if (report.pulled > 0) {
        await this.store.refresh();
      }
    } catch (e) {
      if (e instanceof SyncUnavailableError) {
        this.offline.set(true);
      } else if (e instanceof SyncAuthError) {
        await this.signOut();
        this.error.set(e.message);
      } else {
        this.error.set(e instanceof Error ? e.message : String(e));
      }
    } finally {
      await this.updatePending();
      this.syncing.set(false);
    }
  }

  private async accessToken(): Promise<string> {
    const s = this.session;
    if (!s) {
      throw new SyncAuthError('Signed out.');
    }
    if (s.expiresAt - REFRESH_MARGIN_MS > Date.now()) {
      return s.accessToken;
    }
    try {
      const fresh = await this.auth().refresh(s.refreshToken);
      await this.saveSession(fresh);
      return fresh.accessToken;
    } catch (e) {
      throw e instanceof CloudError ? new SyncAuthError(e.message) : e;
    }
  }

  private async updatePending(): Promise<number> {
    const r = await queryOne<Row>(this.db, 'SELECT COUNT(*) AS n FROM sync_outbox');
    const n = Number(r?.['n'] ?? 0);
    this.pending.set(n);
    return n;
  }

  // ---------- session storage ----------

  private async loadSession(): Promise<CloudSession | null> {
    const r = await queryOne<Row>(this.db, 'SELECT * FROM cloud_session WHERE id = 1');
    return r
      ? {
          userId: String(r['user_id']),
          email: r['email'] === null ? null : String(r['email']),
          accessToken: String(r['access_token']),
          refreshToken: String(r['refresh_token']),
          expiresAt: Number(r['expires_at']),
        }
      : null;
  }

  private async saveSession(s: CloudSession): Promise<void> {
    await this.db.run(
      `INSERT INTO cloud_session (id, user_id, email, access_token, refresh_token, expires_at) VALUES (1, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET user_id = excluded.user_id, email = excluded.email,
         access_token = excluded.access_token, refresh_token = excluded.refresh_token, expires_at = excluded.expires_at`,
      [s.userId, s.email, s.accessToken, s.refreshToken, s.expiresAt],
    );
    this.session = s;
    this.signedIn.set(true);
    this.email.set(s.email);
  }
}

async function loadConfig(): Promise<CloudConfig | null> {
  try {
    const res = await fetch(CONFIG_URL, { cache: 'no-store' });
    if (!res.ok) {
      return null;
    }
    const json: unknown = await res.json();
    return isCloudConfig(json) ? json : null;
  } catch {
    return null;
  }
}
