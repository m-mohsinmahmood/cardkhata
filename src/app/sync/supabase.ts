import type { PullCursor, PulledRow, RemoteRow, RemoteTable, SyncTransport } from './transport';
import { SyncAuthError, SyncConflictError, SyncUnavailableError } from './transport';

// A small client for the few Supabase endpoints CardKhata needs: email-code
// sign-in (GoTrue) and table reads/writes (PostgREST). Plain fetch, no SDK:
// @supabase/supabase-js now requires Node 22, and the app only needs this much.

export interface CloudConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
}

export interface CloudSession {
  userId: string;
  email: string | null;
  accessToken: string;
  refreshToken: string;
  /** ms since the epoch */
  expiresAt: number;
}

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

/** A request the server refused, with its message (e.g. a wrong code). */
export class CloudError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null = null,
  ) {
    super(message);
  }
}

const OVERLAP_MS = 5_000;

export function isCloudConfig(v: unknown): v is CloudConfig {
  const c = v as Partial<CloudConfig> | null;
  return (
    !!c &&
    typeof c.supabaseUrl === 'string' &&
    /^https:\/\/[^/]+$/.test(c.supabaseUrl.replace(/\/$/, '')) &&
    typeof c.supabaseAnonKey === 'string' &&
    c.supabaseAnonKey.length > 20
  );
}

async function send(fetchFn: FetchFn, url: string, init: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetchFn(url, init);
  } catch {
    throw new SyncUnavailableError('Could not reach the server. Check the internet connection.');
  }
  if (res.ok) {
    return res;
  }
  let body: Record<string, unknown> = {};
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    // No JSON body.
  }
  const message = String(body['msg'] ?? body['error_description'] ?? body['message'] ?? `Server error ${res.status}`);
  const code = body['code'] !== undefined ? String(body['code']) : ((body['error_code'] as string | undefined) ?? null);
  if (res.status === 401 || code === 'PGRST301' || code === 'PGRST303') {
    throw new SyncAuthError('Signed out. Please sign in again.');
  }
  if (code === '23505') {
    throw new SyncConflictError(message);
  }
  if (res.status >= 500 || res.status === 429) {
    throw new SyncUnavailableError(message);
  }
  throw new CloudError(message, res.status, code);
}

function base(config: CloudConfig): string {
  return config.supabaseUrl.replace(/\/$/, '');
}

function toSession(json: Record<string, unknown>, now: number): CloudSession {
  const user = (json['user'] ?? {}) as Record<string, unknown>;
  const expiresAt =
    typeof json['expires_at'] === 'number'
      ? json['expires_at'] * 1000
      : now + Number(json['expires_in'] ?? 3600) * 1000;
  if (
    typeof user['id'] !== 'string' ||
    typeof json['access_token'] !== 'string' ||
    typeof json['refresh_token'] !== 'string'
  ) {
    throw new CloudError('Unexpected sign-in response', 500);
  }
  return {
    userId: user['id'],
    email: typeof user['email'] === 'string' ? user['email'] : null,
    accessToken: json['access_token'],
    refreshToken: json['refresh_token'],
    expiresAt,
  };
}

export class SupabaseAuth {
  constructor(
    private readonly config: CloudConfig,
    private readonly fetchFn: FetchFn = (i, init) => fetch(i, init),
    private readonly now: () => number = Date.now,
  ) {}

  private headers(): Record<string, string> {
    return { apikey: this.config.supabaseAnonKey, 'Content-Type': 'application/json' };
  }

  /** Emails a 6-digit sign-in code (creates the account on first use). */
  async sendCode(email: string): Promise<void> {
    await send(this.fetchFn, `${base(this.config)}/auth/v1/otp`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ email, create_user: true }),
    });
  }

  async verifyCode(email: string, code: string): Promise<CloudSession> {
    const res = await send(this.fetchFn, `${base(this.config)}/auth/v1/verify`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ type: 'email', email, token: code }),
    });
    return toSession((await res.json()) as Record<string, unknown>, this.now());
  }

  async refresh(refreshToken: string): Promise<CloudSession> {
    const res = await send(this.fetchFn, `${base(this.config)}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    return toSession((await res.json()) as Record<string, unknown>, this.now());
  }

  /** Revokes the session on the server. Best effort: signing out locally never fails. */
  async signOut(accessToken: string): Promise<void> {
    try {
      await send(this.fetchFn, `${base(this.config)}/auth/v1/logout`, {
        method: 'POST',
        headers: { ...this.headers(), Authorization: `Bearer ${accessToken}` },
      });
    } catch {
      // Offline or already expired: the local session is removed anyway.
    }
  }
}

export class SupabaseTransport implements SyncTransport {
  constructor(
    private readonly config: CloudConfig,
    private readonly userId: string,
    private readonly accessToken: () => Promise<string>,
    private readonly fetchFn: FetchFn = (i, init) => fetch(i, init),
  ) {}

  private async headers(extra: Record<string, string> = {}): Promise<Record<string, string>> {
    return {
      apikey: this.config.supabaseAnonKey,
      Authorization: `Bearer ${await this.accessToken()}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...extra,
    };
  }

  private url(path: string, params: [string, string][] = []): string {
    const q = params.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
    return `${base(this.config)}/rest/v1/${path}${q ? `?${q}` : ''}`;
  }

  async upsert(table: RemoteTable, rows: RemoteRow[]): Promise<void> {
    await send(this.fetchFn, this.url(table, [['on_conflict', 'id']]), {
      method: 'POST',
      headers: await this.headers({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify(rows),
    });
  }

  async softDelete(table: RemoteTable, deletions: { id: string; deletedAt: number }[]): Promise<void> {
    await send(this.fetchFn, this.url('rpc/soft_delete'), {
      method: 'POST',
      headers: await this.headers(),
      body: JSON.stringify({
        p_table: table,
        p_ids: deletions.map((d) => d.id),
        p_deleted_at: deletions.map((d) => d.deletedAt),
      }),
    });
  }

  async pull(table: RemoteTable, after: PullCursor | null, limit: number, overlap = false): Promise<PulledRow[]> {
    const params: [string, string][] = [
      ['select', '*'],
      ['user_id', `eq.${this.userId}`],
      ['order', 'synced_at.asc,id.asc'],
      ['limit', String(limit)],
    ];
    if (after && overlap) {
      params.push(['synced_at', `gte.${new Date(Date.parse(after.syncedAt) - OVERLAP_MS).toISOString()}`]);
    } else if (after) {
      params.push(['or', `(synced_at.gt."${after.syncedAt}",and(synced_at.eq."${after.syncedAt}",id.gt.${after.id}))`]);
    }
    const res = await send(this.fetchFn, this.url(table, params), { method: 'GET', headers: await this.headers() });
    const rows = (await res.json()) as (RemoteRow & { synced_at: string })[];
    return rows.map(({ synced_at, user_id: _u, ...row }) => ({
      row: {
        ...row,
        updated_at: Number(row.updated_at),
        deleted_at: row.deleted_at === null ? null : Number(row.deleted_at),
      } as RemoteRow,
      cursor: { syncedAt: synced_at, id: row.id },
    }));
  }

  async findOne(table: RemoteTable, match: Record<string, string | number>): Promise<RemoteRow | null> {
    const params: [string, string][] = [
      ['select', '*'],
      ['user_id', `eq.${this.userId}`],
      ['deleted_at', 'is.null'],
      ...Object.entries(match).map(([k, v]): [string, string] => [k, `eq.${v}`]),
      ['limit', '1'],
    ];
    const res = await send(this.fetchFn, this.url(table, params), { method: 'GET', headers: await this.headers() });
    const rows = (await res.json()) as RemoteRow[];
    return rows[0] ? { ...rows[0], updated_at: Number(rows[0].updated_at) } : null;
  }
}
