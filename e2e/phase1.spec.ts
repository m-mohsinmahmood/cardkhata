import { expect, test } from '@playwright/test';

import { addCard, addCharge, freshApp, settle } from './helpers';

// Phase 1 gate (PLAN.md): three hand-entered cards show correct totals.
test('three hand-entered cards show correct totals', async ({ page }) => {
  await freshApp(page);
  await addCard(page, 'Card 7855', '7855', 'Teal');
  await addCard(page, 'Card 4894', '4894', 'Violet');
  await addCard(page, 'Card 9577', '9577', 'Graphite');

  await addCharge(page, '7855', '2,981.40', 'SMASH BURGERS FRIES', '2026-10-29');
  await addCharge(page, '7855', '7,604.80', 'ARAMCO', '2026-10-29');
  await addCharge(page, '4894', '17,069.00', 'PAOLAS COSA NOSTRA', '2026-10-25');
  await addCharge(page, '9577', '11,683.00', 'ALPHA TOTAL PARCO', '2026-10-25');
  await addCharge(page, '9577', '1,391.42', "HARRY'S OVEN", '2026-10-25');
  await addCharge(page, '9577', '5,000.00', 'HEALTH ZONE PLUS PHA', '2026-10-25');

  const totals = page.getByLabel('Cycle totals');
  await expect(totals).toContainText('Cycle total · 6 charges');
  await expect(totals).toContainText('PKR 45,729.62');
  await expect(totals).toContainText('10,586.20');
  await expect(totals).toContainText('17,069.00');
  await expect(totals).toContainText('18,074.42');
  await expect(page.getByRole('button', { name: /Card 9577/ })).toContainText('3 charges · last 25 Oct');
  await settle(page);
  await page.screenshot({ path: 'test-results/screens/01-home.png' });

  await page.getByRole('button', { name: /Card 9577/ }).click();
  await expect(page.getByRole('tab', { name: 'All 3' })).toBeVisible();
  await expect(page.locator('text=Sunday, 25 Oct')).toBeVisible();
  await settle(page);
  await page.screenshot({ path: 'test-results/screens/02-card-detail.png' });

  await page.getByRole('button', { name: /Harry's Oven/ }).click();
  await page.getByRole('radio', { name: 'Half' }).click();
  await expect(page.getByText('695.71')).toBeVisible();
  await page.getByRole('radio', { name: 'Added' }).click();
  await settle(page);
  await page.screenshot({ path: 'test-results/screens/03-transaction.png' });
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByText('Shared · owed 695.71')).toBeVisible();
  await expect(page.getByText('17,378.71')).toBeVisible(); // owed by holder (mockup 02)
});
