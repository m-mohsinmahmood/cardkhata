import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

import { SMS_FIXTURES } from '../src/app/core/fixtures';
import { addCard, fixtureInbox, freshApp } from './helpers';

async function setupFixtures(page: Page): Promise<void> {
  await freshApp(page, fixtureInbox(SMS_FIXTURES));
  await addCard(page, 'Card 7855', '7855', 'Teal');
  await addCard(page, 'Card 4894', '4894', 'Violet');
  await addCard(page, 'Card 9577', '9577', 'Graphite');
}

function ddmmyyyy(d: Date): string {
  return `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
}

test('Clear all deletes old transactions and only charges from today are recorded', async ({ page }) => {
  await setupFixtures(page);
  const totals = page.getByLabel('Cycle totals');
  await expect(totals).toContainText('6 charges');

  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('button', { name: /Record charges from/ })).toContainText('Whole inbox');
  const clear = page.getByRole('button', { name: /Clear all transactions/ });
  // A tap only explains; nothing is deleted.
  await clear.click();
  await expect(page.getByText('Press and hold to clear all transactions')).toBeVisible();
  await expect(page.getByText(/Cleared \d+ transaction/)).toHaveCount(0);
  // Hold to confirm.
  await clear.click({ delay: 1800 });
  await expect(page.getByText('Cleared 6 transactions')).toBeVisible();
  // "Today" on the phone (the tests pin its clock), not on this computer.
  const now = await page.evaluate(() => Date.now());
  const today = new Date(now).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  await expect(page.getByRole('button', { name: /Record charges from/ })).toContainText(today);

  // A whole-inbox rescan must not bring the old charges back.
  await page.getByRole('button', { name: /Rescan inbox/ }).click();
  await expect(page.getByText('No new charges')).toBeVisible();
  await page.getByRole('button', { name: 'Home' }).click();
  await expect(totals).toContainText('0 charges');
  await expect(page.getByText(/Limit left/)).toHaveCount(0);
  await expect(page.getByText('Card 7855')).toBeVisible(); // cards are kept

  // A charge that arrives today is recorded.
  const body = `Dear Customer, your BOP Credit Card ending 7855  has been charged for PKR 450.00  on ${ddmmyyyy(new Date(now))}  at CHAYE KHANA            LAHORE         PK .Remaining Limit: 240,000.00`;
  await page.evaluate(
    (queued) => localStorage.setItem('cardkhata-dev-queue', JSON.stringify(queued)),
    [{ key: `t:${now}:1`, androidId: null, address: 'BOP', body, sentAt: now, receivedAt: now, source: 'live' }],
  );
  await page.reload();
  await expect(totals).toContainText('1 charge');
  await expect(totals).toContainText('PKR 450.00');
});

test('setup runs once: it is not reachable again except through "Fix in setup"', async ({ page }) => {
  await freshApp(page);
  await page.goto('/onboarding');
  await expect(page.getByRole('heading', { name: 'Set up in four steps' })).toBeVisible();
  await page.getByRole('button', { name: 'Import my bank SMS' }).click();
  await expect(page).toHaveURL(/\/home$/);

  // Back must not return to setup (it was replaced in history, not stacked under Home).
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Set up in four steps' })).toHaveCount(0);

  // A direct visit is redirected to Home by the guard.
  await page.goto('/onboarding');
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByRole('heading', { name: 'Cards', exact: true })).toBeVisible();

  // Settings → "Fix in setup" still opens it, and Done goes back to Settings without an import.
  await page.goto('/onboarding?fix=1');
  await expect(page.getByRole('heading', { name: 'Set up in four steps' })).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page).toHaveURL(/\/settings$/);
});
