import type { Repo } from '../data/repo';
import { addFixtureCards, fixtureMessages, openTestRepo } from '../data/testing';
import type { CapturedMessage, CaptureSource } from './capture';
import { LAST_SCAN_SETTING, newTxnCount, runCapture, SCAN_OVERLAP_MS, scanSince } from './capture';

/** A phone with an inbox and a native queue. */
class FakePhone implements CaptureSource {
  inbox: CapturedMessage[] = [];
  queue: CapturedMessage[] = [];
  sinceCalls: number[] = [];

  async getQueue() {
    return { messages: [...this.queue] };
  }
  async ackQueue({ keys }: { keys: string[] }) {
    this.queue = this.queue.filter((m) => !keys.includes(m.key));
  }
  async scanInbox({ since }: { since: number }) {
    this.sinceCalls.push(since);
    return { messages: this.inbox.filter((m) => m.receivedAt >= since) };
  }
}

function asCaptured(source: 'live' | 'scan'): CapturedMessage[] {
  return fixtureMessages(source).map((m) => ({
    key: m.androidSmsId ? `id:${m.androidSmsId}` : `t:${m.sentAt}`,
    androidId: m.androidSmsId,
    address: m.sender,
    body: m.body,
    sentAt: m.sentAt!,
    receivedAt: m.receivedAt,
    source,
  }));
}

describe('capture (queue drain + inbox scan)', () => {
  let repo: Repo;
  let phone: FakePhone;

  beforeEach(async () => {
    repo = await openTestRepo();
    await addFixtureCards(repo);
    phone = new FakePhone();
  });

  afterEach(async () => {
    await repo.db.close();
  });

  it('first launch scans the whole inbox and remembers the scan time', async () => {
    phone.inbox = asCaptured('scan');
    const res = await runCapture(repo, phone, { scan: true, now: () => 5_000_000_000_000 });
    expect(phone.sinceCalls).toEqual([0]);
    expect(newTxnCount(res)).toBe(6);
    expect(await repo.getSetting(LAST_SCAN_SETTING)).toBe('5000000000000');
  });

  it('later scans start 48 hours before the last scan', async () => {
    await repo.setSetting(LAST_SCAN_SETTING, '5000000000000');
    await runCapture(repo, phone, { scan: true, now: () => 5_100_000_000_000 });
    expect(phone.sinceCalls).toEqual([5_000_000_000_000 - SCAN_OVERLAP_MS]);
    expect(scanSince(null)).toBe(0);
  });

  it('GATE: queue (live) + whole-inbox scan of the same messages stores each charge once', async () => {
    phone.queue = asCaptured('live').slice(0, 2); // caught live while the app was closed
    phone.inbox = asCaptured('scan'); // the inbox has all six
    const res = await runCapture(repo, phone, { scan: true });
    expect(res.queue.newTxnIds.length).toBe(2);
    expect(res.scan!.newTxnIds.length).toBe(4);
    expect(res.scan!.duplicates).toBe(2);
    expect(phone.queue).toEqual([]); // acked
    expect((await repo.listTxns()).length).toBe(6);

    // Opening the app again re-reads the overlap window: still six.
    await repo.setSetting(LAST_SCAN_SETTING, '0');
    const again = await runCapture(repo, phone, { scan: true });
    expect(newTxnCount(again)).toBe(0);
    expect((await repo.listTxns()).length).toBe(6);
  });

  it('drains the queue without scanning when asked (live event while the app is open)', async () => {
    phone.queue = asCaptured('live').slice(0, 1);
    const res = await runCapture(repo, phone, { scan: false });
    expect(res.scan).toBeNull();
    expect(phone.sinceCalls).toEqual([]);
    expect(res.queue.newTxnIds.length).toBe(1);
  });
});
