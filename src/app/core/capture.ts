import type { Repo } from '../data/repo';
import type { IncomingSms, IngestResult } from './ingest';
import { ingestMessages } from './ingest';
import { DEFAULT_BANK_KEYWORD } from './parser';

// The two capture paths that feed the parser (PLAN.md "Architecture"):
// 1. drain the native queue (receiver + daily worker),
// 2. scan the inbox from the last scan minus a 48-hour overlap (whole inbox on first launch).

export interface CapturedMessage {
  key: string;
  androidId: string | null;
  address: string | null;
  body: string;
  sentAt: number;
  receivedAt: number;
  source: 'live' | 'scan';
}

export interface CaptureSource {
  getQueue(): Promise<{ messages: CapturedMessage[] }>;
  ackQueue(options: { keys: string[] }): Promise<void>;
  scanInbox(options: { since: number }): Promise<{ messages: CapturedMessage[] }>;
}

export const LAST_SCAN_SETTING = 'last_scan_at';
export const SCAN_OVERLAP_MS = 48 * 60 * 60 * 1000;

/**
 * Where an inbox scan starts: the last scan minus a 48-hour overlap (0 = the
 * whole inbox), but never before `recordFrom` — the "Record charges from" cut-off.
 */
export function scanSince(lastScanAt: number | null, recordFrom = 0): number {
  const since = lastScanAt && lastScanAt > 0 ? Math.max(0, lastScanAt - SCAN_OVERLAP_MS) : 0;
  return Math.max(since, recordFrom);
}

export function toIncoming(m: CapturedMessage): IncomingSms {
  return {
    androidSmsId: m.androidId,
    sender: m.address,
    body: m.body,
    sentAt: m.sentAt || null,
    receivedAt: m.receivedAt,
    source: m.source,
  };
}

export interface CaptureResult {
  queue: IngestResult;
  scan: IngestResult | null;
  scannedSince: number | null;
}

export function newTxnCount(r: CaptureResult): number {
  return r.queue.newTxnIds.length + (r.scan?.newTxnIds.length ?? 0);
}

export async function runCapture(
  repo: Repo,
  source: CaptureSource,
  opts: { scan: boolean; keyword?: string; now?: () => number; recordFrom?: number },
): Promise<CaptureResult> {
  const keyword = opts.keyword ?? DEFAULT_BANK_KEYWORD;
  const now = opts.now ?? Date.now;
  const recordFrom = opts.recordFrom ?? 0;
  // Messages received before the cut-off are never recorded (they are still acked).
  const recent = (msgs: CapturedMessage[]) => msgs.filter((m) => m.receivedAt >= recordFrom);

  const queued = (await source.getQueue()).messages;
  const queue = await ingestMessages(repo, recent(queued).map(toIncoming), keyword);
  // Ack only after a clean store; otherwise the queue re-delivers next time
  // (de-duplication makes re-delivery harmless).
  if (queued.length > 0 && queue.errors.length === 0) {
    await source.ackQueue({ keys: queued.map((m) => m.key) });
  }

  if (!opts.scan) {
    return { queue, scan: null, scannedSince: null };
  }
  const last = Number((await repo.getSetting(LAST_SCAN_SETTING)) ?? 0);
  const since = scanSince(last, recordFrom);
  const startedAt = now();
  const scanned = (await source.scanInbox({ since })).messages;
  const scan = await ingestMessages(repo, recent(scanned).map(toIncoming), keyword);
  if (scan.errors.length === 0) {
    await repo.setSetting(LAST_SCAN_SETTING, String(startedAt));
  }
  return { queue, scan, scannedSince: since };
}
