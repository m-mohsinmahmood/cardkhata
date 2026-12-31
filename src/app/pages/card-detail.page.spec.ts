import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { NavController, provideIonicAngular } from '@ionic/angular/standalone';

import type { Card, Settlement, Txn } from '../core/models';
import { AppStore } from '../services/app-store.service';
import { StatementService } from '../services/statement.service';
import { SyncService } from '../services/sync.service';
import { CardDetailPage } from './card-detail.page';

const CARD: Card = {
  id: 1,
  holderName: 'Card 7855',
  last4: '7855',
  colour: 'teal',
  trackSplitwise: true,
  createdAt: 0,
  cardAccountId: 1,
};

describe('CardDetailPage (skeleton handoff)', () => {
  it('shows placeholders while the card loads, then hands off to the real content', async () => {
    let release: (txns: Txn[]) => void = () => undefined;
    const txns = new Promise<Txn[]>((r) => (release = r));
    const store = {
      version: signal(0),
      cycle: signal({ start: '2026-10-23', end: '2026-11-22' }),
      repo: {
        getCard: async (): Promise<Card> => CARD,
        listTxns: (): Promise<Txn[]> => txns,
        getSettlement: async (): Promise<Settlement | null> => null,
      },
    };
    await TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideIonicAngular(),
        { provide: AppStore, useValue: store },
        { provide: SyncService, useValue: {} },
        { provide: StatementService, useValue: {} },
        { provide: NavController, useValue: {} },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: '1' }) } } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(CardDetailPage);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[aria-label="Loading card"]')).not.toBeNull();
    expect(el.querySelectorAll('.skeleton').length).toBeGreaterThan(5);
    expect(el.querySelector('[role="tablist"]')).toBeNull();

    release([]);
    await new Promise((r) => setTimeout(r, 10));
    fixture.detectChanges();
    expect(el.querySelector('[aria-label="Loading card"]')).toBeNull();
    const hero = el.querySelector('section.handoff-in');
    expect(hero?.textContent).toContain('7855');
    expect(el.querySelector('app-segmented.handoff-in [role="tablist"]')).not.toBeNull();
    expect(el.textContent).toContain('No charges on this card this cycle.');
  });
});
