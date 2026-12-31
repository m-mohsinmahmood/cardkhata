import type { CloudConfig, FetchFn } from './supabase';
import { CloudError, isCloudConfig, SupabaseAuth, SupabaseTransport } from './supabase';
import { SyncAuthError, SyncConflictError, SyncUnavailableError } from './transport';

const CONFIG: CloudConfig = { supabaseUrl: 'https://abc.supabase.co', supabaseAnonKey: 'anon-key-0123456789abcdef' };
const USER = '11111111-1111-4111-8111-111111111111';

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function fakeFetch(responses: (Response | Error)[]): { fetchFn: FetchFn; calls: Call[] } {
  const calls: Call[] = [];
  const fetchFn: FetchFn = async (url, init) => {
    calls.push({
      url,
      method: init?.method ?? 'GET',
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    const next = responses.shift();
    if (!next) {
      throw new Error('unexpected request');
    }
    if (next instanceof Error) {
      throw next;
    }
    return next;
  };
  return { fetchFn, calls };
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const SESSION_JSON = {
  access_token: 'access-1',
  refresh_token: 'refresh-1',
  expires_at: 1_800_000_000,
  user: { id: USER, email: 'me@example.test' },
};

describe('Supabase client', () => {
  it('accepts only a complete https config', () => {
    expect(isCloudConfig(CONFIG)).toBeTrue();
    expect(
      isCloudConfig({ supabaseUrl: 'http://abc.supabase.co', supabaseAnonKey: CONFIG.supabaseAnonKey }),
    ).toBeFalse();
    expect(isCloudConfig({ supabaseUrl: CONFIG.supabaseUrl, supabaseAnonKey: '' })).toBeFalse();
    expect(isCloudConfig(null)).toBeFalse();
  });

  describe('sign-in', () => {
    it('emails a code, then exchanges it for a session', async () => {
      const { fetchFn, calls } = fakeFetch([json({}), json(SESSION_JSON)]);
      const auth = new SupabaseAuth(CONFIG, fetchFn);
      await auth.sendCode('me@example.test');
      const session = await auth.verifyCode('me@example.test', '123456');

      expect(calls[0].url).toBe('https://abc.supabase.co/auth/v1/otp');
      expect(calls[0].body).toEqual({ email: 'me@example.test', create_user: true });
      expect(calls[0].headers['apikey']).toBe(CONFIG.supabaseAnonKey);
      expect(calls[1].url).toBe('https://abc.supabase.co/auth/v1/verify');
      expect(calls[1].body).toEqual({ type: 'email', email: 'me@example.test', token: '123456' });
      expect(session).toEqual({
        userId: USER,
        email: 'me@example.test',
        accessToken: 'access-1',
        refreshToken: 'refresh-1',
        expiresAt: 1_800_000_000_000,
      });
    });

    it('shows the server message for a wrong code', async () => {
      const { fetchFn } = fakeFetch([
        json({ code: 403, error_code: 'otp_expired', msg: 'Token has expired or is invalid' }, 403),
      ]);
      await expectAsync(new SupabaseAuth(CONFIG, fetchFn).verifyCode('me@example.test', '000000')).toBeRejectedWith(
        jasmine.objectContaining({ message: 'Token has expired or is invalid', status: 403 }),
      );
    });

    it('refreshes a session', async () => {
      const { fetchFn, calls } = fakeFetch([
        json({ ...SESSION_JSON, access_token: 'access-2', expires_at: undefined, expires_in: 3600 }),
      ]);
      const session = await new SupabaseAuth(CONFIG, fetchFn, () => 1000).refresh('refresh-1');
      expect(calls[0].url).toBe('https://abc.supabase.co/auth/v1/token?grant_type=refresh_token');
      expect(calls[0].body).toEqual({ refresh_token: 'refresh-1' });
      expect(session.accessToken).toBe('access-2');
      expect(session.expiresAt).toBe(1000 + 3_600_000);
    });

    it('signing out never fails, even offline', async () => {
      const { fetchFn } = fakeFetch([new TypeError('Failed to fetch')]);
      await expectAsync(new SupabaseAuth(CONFIG, fetchFn).signOut('access-1')).toBeResolved();
    });
  });

  describe('sync transport', () => {
    const transport = (fetchFn: FetchFn): SupabaseTransport =>
      new SupabaseTransport(CONFIG, USER, async () => 'access-1', fetchFn);

    it('upserts by id with merge-duplicates, as the signed-in user', async () => {
      const { fetchFn, calls } = fakeFetch([new Response(null, { status: 201 })]);
      await transport(fetchFn).upsert('cards', [{ id: 'c1', updated_at: 5, last4: '7855' }]);
      expect(calls[0].method).toBe('POST');
      expect(calls[0].url).toBe('https://abc.supabase.co/rest/v1/cards?on_conflict=id');
      expect(calls[0].headers['Authorization']).toBe('Bearer access-1');
      expect(calls[0].headers['Prefer']).toBe('resolution=merge-duplicates,return=minimal');
      expect(calls[0].body).toEqual([{ id: 'c1', updated_at: 5, last4: '7855' }]);
    });

    it('maps server errors: unique clash, expired session, offline, server down', async () => {
      const t = (r: Response | Error) => transport(fakeFetch([r]).fetchFn).upsert('transactions', []);
      await expectAsync(t(json({ code: '23505', message: 'duplicate key' }, 409))).toBeRejectedWithError(
        SyncConflictError,
      );
      await expectAsync(t(json({ code: 'PGRST301', message: 'JWT expired' }, 401))).toBeRejectedWithError(
        SyncAuthError,
      );
      await expectAsync(t(new TypeError('Failed to fetch'))).toBeRejectedWithError(SyncUnavailableError);
      await expectAsync(t(json({ message: 'upstream' }, 503))).toBeRejectedWithError(SyncUnavailableError);
      await expectAsync(t(json({ code: '23503', message: 'foreign key' }, 409))).toBeRejectedWithError(CloudError);
    });

    it('soft-deletes through the soft_delete function', async () => {
      const { fetchFn, calls } = fakeFetch([new Response(null, { status: 204 })]);
      await transport(fetchFn).softDelete('gaps', [
        { id: 'g1', deletedAt: 10 },
        { id: 'g2', deletedAt: 20 },
      ]);
      expect(calls[0].url).toBe('https://abc.supabase.co/rest/v1/rpc/soft_delete');
      expect(calls[0].body).toEqual({ p_table: 'gaps', p_ids: ['g1', 'g2'], p_deleted_at: [10, 20] });
    });

    it('pulls own rows in (synced_at, id) order after the cursor, overlapping only the first page', async () => {
      const row = {
        id: 't1',
        user_id: USER,
        updated_at: 7,
        deleted_at: null,
        synced_at: '2026-12-31T10:00:05.123456+00:00',
      };
      const { fetchFn, calls } = fakeFetch([json([row]), json([])]);
      const after = { syncedAt: '2026-12-31T10:00:05.123456+00:00', id: 't0' };
      const pulled = await transport(fetchFn).pull('transactions', after, 500, true);
      await transport(fetchFn).pull('transactions', after, 500, false);

      const first = new URL(calls[0].url).searchParams;
      expect(first.get('user_id')).toBe(`eq.${USER}`);
      expect(first.get('order')).toBe('synced_at.asc,id.asc');
      expect(first.get('limit')).toBe('500');
      expect(first.get('synced_at')).toBe('gte.2026-12-31T10:00:00.123Z');
      const second = new URL(calls[1].url).searchParams;
      expect(second.get('or')).toBe(
        '(synced_at.gt."2026-12-31T10:00:05.123456+00:00",and(synced_at.eq."2026-12-31T10:00:05.123456+00:00",id.gt.t0))',
      );
      expect(pulled).toEqual([
        { row: { id: 't1', updated_at: 7, deleted_at: null }, cursor: { syncedAt: row.synced_at, id: 't1' } },
      ]);
    });

    it('finds a live row by natural key', async () => {
      const { fetchFn, calls } = fakeFetch([json([{ id: 'x', updated_at: '9', dedupe_hash: 'sms:1' }])]);
      const hit = await transport(fetchFn).findOne('transactions', { dedupe_hash: 'sms:1' });
      const q = new URL(calls[0].url).searchParams;
      expect(q.get('dedupe_hash')).toBe('eq.sms:1');
      expect(q.get('deleted_at')).toBe('is.null');
      expect(hit).toEqual({ id: 'x', updated_at: 9, dedupe_hash: 'sms:1' });
    });
  });
});
