import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

import { SMS_FIXTURES } from '../src/app/core/fixtures';
import { addCard, fixtureInbox, freshApp, settle } from './helpers';

async function setupFixtures(page: Page): Promise<void> {
  await freshApp(page, fixtureInbox(SMS_FIXTURES));
  await addCard(page, 'Card 7855', '7855', 'Teal');
  await addCard(page, 'Card 4894', '4894', 'Violet');
  await addCard(page, 'Card 9577', '9577', 'Graphite');
}

async function alertInput(page: Page, index: number, value: string): Promise<void> {
  await page.locator('ion-alert input').nth(index).fill(value);
}

test('rename once → remembered; settle cycle → locked; share statement', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await setupFixtures(page);

  // Rename "Health Zone Plus Pha" → remembered for its bank text.
  await page.getByRole('button', { name: /Card 9577/ }).click();
  await page.getByRole('button', { name: /Health Zone Plus Pha/ }).click();
  await page.getByRole('button', { name: /Merchant name/ }).click();
  await alertInput(page, 0, 'Health Zone Pharmacy');
  await page.locator('ion-alert').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Health Zone Pharmacy').first()).toBeVisible();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.locator('app-txn-row', { hasText: 'Health Zone Pharmacy' })).toBeVisible();

  // Settle the cycle: received 18,000.00 of 18,074.42 owed → short by 74.42, cycle locked.
  await page.getByRole('button', { name: 'Card options' }).click();
  await page.getByRole('menuitem', { name: 'Settle this cycle' }).click();
  await alertInput(page, 0, '18,000.00');
  await alertInput(page, 1, '2026-11-25');
  await page.locator('ion-alert').getByRole('button', { name: 'Settle' }).click();
  await expect(page.getByText('Settled 25 Nov · received 18,000.00')).toBeVisible();
  await expect(page.getByText('Short by 74.42')).toBeVisible();
  await settle(page);
  await page.screenshot({ path: 'test-results/screens/p4-settled.png' });

  // Let the "Settled" toast go first: it sits over the list.
  await expect(page.locator('ion-toast', { hasText: 'Settled — short by' })).toHaveCount(1);
  await expect(page.locator('ion-toast')).toHaveCount(0, { timeout: 10_000 });
  // Regression check: the page must be visible to screen readers again after the alert + toast.
  await expect(page.locator('ion-router-outlet')).not.toHaveAttribute('aria-hidden', 'true');
  await page.getByRole('button', { name: /Alpha Total Parco/ }).click();
  await expect(page.getByRole('radio', { name: 'Added' })).toBeDisabled();
  await expect(page.getByText(/Cycle settled 25 Nov/)).toBeVisible();
  await page.getByRole('button', { name: 'Back', exact: true }).click();

  // Share statement → clipboard in the browser (share sheet on the phone).
  await page.getByRole('button', { name: 'Share cycle statement' }).click();
  await expect(page.getByText('Statement copied — paste it into WhatsApp')).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain('*Card 9577* · card •••• 9577');
  expect(text).toContain('25 Oct · Health Zone Pharmacy · 5,000.00 …');
  expect(text).toContain('Charged: PKR 18,074.42');
  expect(text).toContain('Settled 25 Nov: received PKR 18,000.00 — short by PKR 74.42');

  // Unsettle unlocks again.
  await page.getByRole('button', { name: 'Card options' }).click();
  await page.getByRole('menuitem', { name: 'Unsettle this cycle' }).click();
  await expect(page.getByText(/Settled 25 Nov/)).toHaveCount(0);

  // The alias shows in Settings.
  await page.getByRole('button', { name: 'Back to home' }).click();
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByText('HEALTH ZONE PLUS PHA')).toBeVisible();
});

test('backup export, then restore into an empty app', async ({ page }) => {
  await setupFixtures(page);
  await page.getByRole('button', { name: 'Settings' }).click();

  const downloads: { name: string; path: string }[] = [];
  page.on('download', async (d) => downloads.push({ name: d.suggestedFilename(), path: await d.path() }));
  await page.getByRole('button', { name: /Export & share now/ }).click();
  await expect.poll(() => downloads.length).toBe(2);
  const json = downloads.find((d) => d.name.endsWith('.json'))!;
  const csv = downloads.find((d) => d.name.endsWith('.csv'))!;
  expect(json.name).toMatch(/^cardkhata-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const fs = await import('node:fs');
  expect(fs.readFileSync(csv.path, 'utf8').split('\r\n')[0]).toContain('date,card_last4,holder,merchant');

  // Wipe, then restore.
  await freshApp(page);
  await expect(page.getByText('Add your cards')).toBeVisible();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('input[type=file]').setInputFiles(json.path);
  await page.locator('ion-alert').getByRole('button', { name: 'Replace' }).click();
  await expect(page.getByText('Restored 6 transactions')).toBeVisible();
  await page.getByRole('button', { name: 'Home' }).click();
  const totals = page.getByLabel('Cycle totals');
  await expect(totals).toContainText('Cycle total · 6 charges');
  await expect(totals).toContainText('PKR 45,729.62');
});

test('a file that is not a backup is refused and nothing changes', async ({ page }) => {
  await setupFixtures(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'notes.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"hello": 1}'),
  });
  await page.locator('ion-alert').getByRole('button', { name: 'Replace' }).click();
  await expect(page.getByText('This is not a CardKhata backup file.')).toBeVisible();
  await page.getByRole('button', { name: 'Home' }).click();
  await expect(page.getByLabel('Cycle totals')).toContainText('Cycle total · 6 charges');
});
