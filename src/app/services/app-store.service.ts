import { computed, Injectable, signal } from '@angular/core';

import type { Cycle } from '../core/billing-cycle';
import { cycleForDate, DEFAULT_STATEMENT_DAY, listCycles } from '../core/billing-cycle';
import { todayIso } from '../core/dates';
import type { Card, Txn } from '../core/models';
import type { Totals } from '../core/totals';
import { computeTotals } from '../core/totals';
import type { Repo } from '../data/repo';
import { DatabaseService } from './database.service';

export interface CardSummary {
  card: Card;
  totals: Totals;
  lastDate: string | null;
}

export const SETTING = {
  statementDay: 'statement_day',
  bankKeyword: 'bank_keyword',
  lastScanAt: 'last_scan_at',
  onboarded: 'onboarded',
  reminderWeekday: 'reminder_weekday',
  reminderHour: 'reminder_hour',
  appLock: 'app_lock',
  lastBackupAt: 'last_backup_at',
  autoBackup: 'auto_backup',
  /** "Record charges from" cut-off (ms); SMS received earlier are never imported. */
  recordFrom: 'record_from',
} as const;

/**
 * App-wide state as signals. Screens read from here; anything that writes to the
 * database calls `refresh()` afterwards so every screen sees the change.
 */
@Injectable({ providedIn: 'root' })
export class AppStore {
  readonly cards = signal<Card[]>([]);
  readonly statementDay = signal(DEFAULT_STATEMENT_DAY);
  readonly cycle = signal<Cycle>(cycleForDate(todayIso(), DEFAULT_STATEMENT_DAY));
  readonly cycleTxns = signal<Txn[]>([]);
  readonly cycles = signal<Cycle[]>([]);
  readonly pendingCount = signal(0);
  readonly limitLeftPaisa = signal<number | null>(null);
  /** Open gaps + review messages (Review tab badge, Home alert strip). */
  readonly reviewCount = signal(0);
  /** Bumped after every refresh; detail screens reload when it changes. */
  readonly version = signal(0);
  readonly ready = signal(false);

  readonly cardSummaries = computed<CardSummary[]>(() => {
    const txns = this.cycleTxns();
    return this.cards().map((card) => {
      const own = txns.filter((t) => t.cardId === card.id);
      return { card, totals: computeTotals(own), lastDate: own[0]?.txnDate ?? null };
    });
  });

  readonly cycleTotals = computed(() => computeTotals(this.cycleTxns()));

  private explicitCycle = false;

  constructor(private readonly database: DatabaseService) {}

  get repo(): Repo {
    return this.database.repo;
  }

  async init(): Promise<void> {
    await this.database.open();
    await this.refresh();
    this.ready.set(true);
  }

  selectCycle(cycle: Cycle): void {
    this.explicitCycle = true;
    this.cycle.set(cycle);
    void this.refresh();
  }

  async refresh(): Promise<void> {
    const repo = this.repo;
    const day = Number((await repo.getSetting(SETTING.statementDay)) ?? DEFAULT_STATEMENT_DAY);
    this.statementDay.set(day >= 1 && day <= 31 ? day : DEFAULT_STATEMENT_DAY);
    const today = todayIso();
    const current = this.explicitCycle
      ? cycleForDate(this.cycle().end, this.statementDay())
      : cycleForDate(today, this.statementDay());
    this.cycle.set(current);

    const range = await repo.txnDateRange();
    const newest = range && range.max > today ? range.max : today;
    this.cycles.set(listCycles(range?.min ?? today, newest, this.statementDay()));

    const [cards, txns, pending, limit] = await Promise.all([
      repo.listCards(),
      repo.listTxns({ from: current.start, to: current.end }),
      repo.listTxns({ status: 'pending' }),
      repo.latestRemainingLimit(),
    ]);
    this.cards.set(cards);
    this.cycleTxns.set(txns);
    this.pendingCount.set(pending.length);
    this.limitLeftPaisa.set(limit);
    this.version.update((v) => v + 1);
  }
}
