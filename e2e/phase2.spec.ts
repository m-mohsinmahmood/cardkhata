import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

import { SMS_FIXTURES } from '../src/app/core/fixtures';
import { addCard, freshApp, settle } from './helpers';

// Browser run of the phase 2 gate: the web build of the CardKhata plugin reads a
// fake inbox / queue from localStorage, so the real parser, de-dupe and screens
// are exercised end to end. (The on-phone half of the gate is in PROGRESS.md.)
const times = [
  Date.UTC(2026, 9, 29, 15, 30),
  Date.UTC(2026, 9, 29, 9, 0),
  Date.UTC(2026, 9, 25, 16, 0),
  Date.UTC(2026, 9, 25, 12, 0),
  Date.UTC(2026, 9, 25, 11, 0),
  Date.UTC(2026, 9, 25, 10, 0),
];
const inbox = SMS_FIXTURES.map((body, i) => ({
  androidId: String(100 + i),
  address: 'BOP',
  body,
  sentAt: times[i] - 5000,
  receivedAt: times[i],
}));

async function setStorage(page: Page, key: string, value: unknown): Promise<void> {
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [key, JSON.stringify(value)] as const);
}

test('whole inbox imported with zero duplicates; a new SMS appears', async ({ page }) => {
  // First launch reads the whole inbox; charges wait in Review until the cards exist.
  await freshApp(page, inbox);
  await addCard(page, 'Card 7855', '7855', 'Teal');
  await addCard(page, 'Card 4894', '4894', 'Violet');
  await addCard(page, 'Card 9577', '9577', 'Graphite');
  const totals = page.getByLabel('Cycle totals');
  await expect(totals).toContainText('Cycle total · 6 charges');
  await expect(totals).toContainText('PKR 45,729.62');
  await expect(page.getByText('Limit left 250,595.87')).toBeVisible();

  // Re-open twice: the inbox is re-read, nothing doubles.
  await page.reload();
  await page.reload();
  await expect(totals).toContainText('Cycle total · 6 charges');
  await expect(totals).toContainText('PKR 45,729.62');

  // A message the receiver queued while the app was closed.
  const live =
    'Dear Customer, your BOP Credit Card ending 4894  has been charged for PKR 1,200.00  on 30-10-2026  at CHAYE KHANA            LAHORE         PK .Remaining Limit: 249,395.87';
  const sentAt = Date.UTC(2026, 9, 30, 8, 0);
  await setStorage(page, 'cardkhata-dev-queue', [
    {
      key: `t:${sentAt}:1`,
      androidId: null,
      address: 'BOP',
      body: live,
      sentAt,
      receivedAt: sentAt + 2000,
      source: 'live',
    },
  ]);
  await page.reload();
  await expect(totals).toContainText('Cycle total · 7 charges');
  await expect(totals).toContainText('PKR 46,929.62');
  // The inbox now also has it (with an id): still seven.
  await setStorage(page, 'cardkhata-dev-inbox', [
    ...inbox,
    { androidId: '200', address: 'BOP', body: live, sentAt, receivedAt: sentAt + 2500 },
  ]);
  await page.reload();
  await expect(totals).toContainText('Cycle total · 7 charges');
  await settle(page);
  await page.screenshot({ path: 'test-results/screens/p2-home.png' });

  // Original SMS is stored and viewable.
  await page.getByRole('button', { name: /Card 4894/ }).click();
  await page.getByRole('button', { name: /Chaye Khana/ }).click();
  await page.getByRole('button', { name: /Original SMS/ }).click();
  const sheet = page.locator('ion-modal');
  await expect(sheet.getByText(/at CHAYE KHANA {2,}LAHORE/)).toBeVisible();
  await expect(sheet.getByText(/caught live/)).toBeVisible();
  await settle(page);
  await page.screenshot({ path: 'test-results/screens/p2-sms-sheet.png' });
});

test('an SMS for an unregistered card waits in Review and is filed when the card is added', async ({ page }) => {
  await freshApp(page, inbox);
  await expect(page.getByText('6 messages to check')).toBeVisible();
  await addCard(page, 'Card 9577', '9577', 'Graphite');
  await expect(page.getByRole('button', { name: /Card 9577/ })).toContainText('3 charges');
  await expect(page.getByText('3 messages to check')).toBeVisible();
});
