import type { Repo } from '../data/repo';
import { addFixtureCards, fixtureMessages, openTestRepo } from '../data/testing';
import { BackupError, CSV_HEADER, exportBackup, restoreBackup, transactionsCsv } from './backup';
import { cycleForDate } from './billing-cycle';
import { findChainGaps } from './gap-check';
import { ingestMessages } from './ingest';
import { halfOf } from './money';
import { buildStatement, settlementDifference } from './statement';

describe('phase 4: aliases, settlements, backup, statement', () => {
  let repo: Repo;

  beforeEach(async () => {
    repo = await openTestRepo();
    await addFixtureCards(repo);
    await ingestMessages(repo, fixtureMessages());
  });

  afterEach(async () => {
    await repo.db.close();
  });

  describe('merchant aliases', () => {
    it('renaming once applies to existing charges and every future one', async () => {
      const changed = await repo.setAlias('HEALTH ZONE PLUS PHA', 'Health Zone Pharmacy', 'pharmacy');
      expect(changed).toBe(1);
      expect((await repo.listTxns()).find((t) => t.merchantRaw === 'HEALTH ZONE PLUS PHA')!.merchantDisplay).toBe(
        'Health Zone Pharmacy',
      );
      const res = await ingestMessages(repo, [
        {
          androidSmsId: '700',
          sender: 'BOP',
          body: 'Dear Customer, your BOP Credit Card ending 9577  has been charged for PKR 900.00  on 30-10-2026  at HEALTH ZONE PLUS PHA   LAHORE         PK .Remaining Limit: 249,695.87',
          sentAt: Date.UTC(2026, 9, 30, 10, 0),
          receivedAt: Date.UTC(2026, 9, 30, 10, 0),
          source: 'scan',
        },
      ]);
      const fresh = (await repo.getTxn(res.newTxnIds[0]))!;
      expect(fresh.merchantDisplay).toBe('Health Zone Pharmacy');
      expect(fresh.category).toBe('pharmacy');
    });

    it('sets a category without losing it on rename (PLAN.md example: Total Parco (fuel))', async () => {
      await repo.setAlias('PAOLAS COSA NOSTRA', 'Paolas Cosa Nostra', 'food');
      await repo.setAlias('ALPHA TOTAL PARCO', 'Total Parco (fuel)', null);
      const all = await repo.listTxns();
      expect(all.find((t) => t.merchantRaw === 'PAOLAS COSA NOSTRA')!.category).toBe('food');
      const parco = all.find((t) => t.merchantRaw === 'ALPHA TOTAL PARCO')!;
      expect(parco.merchantDisplay).toBe('Total Parco (fuel)');
      expect(parco.category).toBe('fuel'); // kept the guessed category
    });
  });

  describe('settle cycle', () => {
    it('records what was received and the difference against owed', async () => {
      const card = (await repo.getCardByLast4('9577'))!;
      const cycle = cycleForDate('2026-10-25', 22);
      await repo.settle(card.id, cycle.end, 1807442, 1800000, '2026-11-25');
      const s = (await repo.getSettlement(card.id, cycle.end))!;
      expect(settlementDifference(s)).toBe(-7442); // short by 74.42
      await repo.settle(card.id, cycle.end, 1807442, 1807442, '2026-11-26');
      expect(settlementDifference((await repo.getSettlement(card.id, cycle.end))!)).toBe(0);
      await repo.unsettle(card.id, cycle.end);
      expect(await repo.getSettlement(card.id, cycle.end)).toBeNull();
    });
  });

  describe('backup', () => {
    it('round-trips every table exactly', async () => {
      await repo.setAlias('ARAMCO', 'Aramco Fuel', 'fuel');
      await repo.syncGaps(findChainGaps(await repo.listChain()));
      await repo.setSetting('statement_day', '22');
      const card = (await repo.getCardByLast4('4894'))!;
      await repo.settle(card.id, '2026-11-22', 1706900, 1706900, '2026-11-20');
      const before = await exportBackup(repo.db);
      const json = JSON.parse(JSON.stringify(before));

      const other = await openTestRepo();
      const counts = await restoreBackup(other.db, json);
      expect(counts.transactions).toBe(6);
      expect(counts.cards).toBe(3);
      const after = await exportBackup(other.db);
      expect(after.tables).toEqual(before.tables);
      await other.db.close();
    });

    it('rejects a file that is not a backup without touching the data', async () => {
      await expectAsync(restoreBackup(repo.db, { hello: 1 })).toBeRejectedWithError(BackupError);
      await expectAsync(
        restoreBackup(repo.db, { format: 'cardkhata-backup', schemaVersion: 999, tables: {} }),
      ).toBeRejectedWithError(BackupError, /newer version/);
      expect((await repo.listTxns()).length).toBe(6);
    });

    it('rolls back completely when a row is invalid', async () => {
      const b = JSON.parse(JSON.stringify(await exportBackup(repo.db)));
      b.tables.cards.push({
        id: 99,
        holder_name: 'Bad',
        last4: 'abcd',
        colour: 'teal',
        track_splitwise: 1,
        created_at: 1,
      });
      await expectAsync(restoreBackup(repo.db, b)).toBeRejected();
      expect((await repo.listTxns()).length).toBe(6);
      expect((await repo.listCards()).length).toBe(3);
    });

    it('exports a CSV of transactions with plain amounts and escaped text', async () => {
      const txns = await repo.listTxns();
      const harry = txns.find((t) => t.merchantRaw === "HARRY'S OVEN")!;
      await repo.updateTxn(harry.id, { owedPaisa: halfOf(harry.amountPaisa), note: 'dinner, "shared"' });
      const csv = transactionsCsv(await repo.listTxns(), await repo.listCards());
      const lines = csv.trim().split('\r\n');
      expect(lines[0]).toBe(CSV_HEADER.join(','));
      expect(lines.length).toBe(7);
      expect(lines).toContain(
        `2026-10-25,9577,Card 9577,Harry's Oven,HARRY'S OVEN,Lahore,food,PKR,1391.42,695.71,pending,sms,298812.07,"dinner, ""shared"""`,
      );
    });
  });

  describe('share statement', () => {
    it('lists the cycle with totals and Splitwise marks', async () => {
      const card = (await repo.getCardByLast4('9577'))!;
      const cycle = cycleForDate('2026-10-25', 22);
      const txns = await repo.listTxns({ cardId: card.id, from: cycle.start, to: cycle.end });
      const harry = txns.find((t) => t.merchantRaw === "HARRY'S OVEN")!;
      await repo.updateTxn(harry.id, { owedPaisa: halfOf(harry.amountPaisa) });
      await repo.setStatus(
        txns.filter((t) => t.merchantRaw !== 'HEALTH ZONE PLUS PHA').map((t) => t.id),
        'added',
      );
      const fresh = await repo.listTxns({ cardId: card.id, from: cycle.start, to: cycle.end });
      const text = buildStatement(card, cycle, fresh, null);
      expect(text.split('\n')).toEqual([
        '*Card 9577* · card •••• 9577',
        'Cycle 23 Oct – 22 Nov',
        '',
        '25 Oct · Health Zone Plus Pha · 5,000.00 …',
        "25 Oct · Harry's Oven · 1,391.42 (owed 695.71) ✓",
        '25 Oct · Alpha Total Parco · 11,683.00 ✓',
        '',
        'Charged: PKR 18,074.42',
        'Owed: PKR 17,378.71',
        'In Splitwise: 2 of 3',
        '✓ in Splitwise · … pending',
      ]);
    });

    it('adds the settlement line', async () => {
      const card = (await repo.getCardByLast4('4894'))!;
      const cycle = cycleForDate('2026-10-25', 22);
      const txns = await repo.listTxns({ cardId: card.id, from: cycle.start, to: cycle.end });
      const text = buildStatement(card, cycle, txns, {
        id: 1,
        cardId: card.id,
        cycleEnd: cycle.end,
        owedPaisa: 1706900,
        receivedPaisa: 1700000,
        receivedOn: '2026-11-20',
        createdAt: 0,
      });
      expect(text).toContain('Settled 20 Nov: received PKR 17,000.00 — short by PKR 69.00');
    });
  });
});
