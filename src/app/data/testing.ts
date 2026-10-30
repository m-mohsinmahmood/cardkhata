import { SMS_FIXTURES } from '../core/fixtures';
import type { IncomingSms } from '../core/ingest';
import { migrate } from './migrations';
import { Repo } from './repo';
import { setSqlJsWasmBase, SqlJsDb } from './sqljs-db';

setSqlJsWasmBase('/base/node_modules/sql.js/dist/');

/** A fresh, fully migrated in-memory database for unit tests. */
export async function openTestRepo(now: () => number = Date.now): Promise<Repo> {
  const db = await SqlJsDb.open();
  await migrate(db);
  return new Repo(db, now);
}

/**
 * The six PLAN.md fixtures as incoming SMS, timestamped in the order the bank
 * sent them (the list is newest first): 25 Oct 10:00, 10:30… then 29 Oct.
 */
export function fixtureMessages(source: 'live' | 'scan' = 'scan'): IncomingSms[] {
  const times = [
    Date.UTC(2026, 9, 29, 15, 30), // Smash Burgers
    Date.UTC(2026, 9, 29, 9, 0), // Aramco
    Date.UTC(2026, 9, 25, 16, 0), // Paolas
    Date.UTC(2026, 9, 25, 12, 0), // Alpha Total Parco
    Date.UTC(2026, 9, 25, 11, 0), // Harry's Oven
    Date.UTC(2026, 9, 25, 10, 0), // Health Zone
  ];
  return SMS_FIXTURES.map((body, i) => ({
    androidSmsId: source === 'scan' ? String(100 + i) : null,
    sender: 'BOP',
    body,
    sentAt: times[i] - 5000,
    receivedAt: times[i],
    source,
  }));
}

export async function addFixtureCards(repo: Repo): Promise<void> {
  await repo.insertCard({ holderName: 'Card 7855', last4: '7855', colour: 'teal', trackSplitwise: true });
  await repo.insertCard({ holderName: 'Card 4894', last4: '4894', colour: 'violet', trackSplitwise: true });
  await repo.insertCard({ holderName: 'Card 9577', last4: '9577', colour: 'graphite', trackSplitwise: true });
}
