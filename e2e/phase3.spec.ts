import { expect, test } from '@playwright/test';
import type { CDPSession, Locator, Page } from '@playwright/test';

import { SMS_FIXTURES } from '../src/app/core/fixtures';
import { addCard, fixtureInbox, freshApp, settle } from './helpers';

async function setupFixtures(page: Page): Promise<void> {
  await freshApp(page, fixtureInbox(SMS_FIXTURES));
  await addCard(page, 'Card 7855', '7855', 'Teal');
  await addCard(page, 'Card 4894', '4894', 'Violet');
  await addCard(page, 'Card 9577', '9577', 'Graphite');
}

/**
 * Real finger input through one CDP session per test (Ionic ignores mouse drags
 * on touch devices). Re-creating the session between gestures can leave Chrome
 * waiting on a half-finished touch, so the test owns one and detaches it at the end.
 */
class Finger {
  private constructor(private readonly cdp: CDPSession) {}

  static async on(page: Page): Promise<Finger> {
    return new Finger(await page.context().newCDPSession(page));
  }

  async swipe(row: Locator, dx: number): Promise<void> {
    const box = (await row.locator('ion-item').boundingBox())!;
    const y = box.y + box.height / 2;
    const x = dx > 0 ? box.x + 40 : box.x + box.width - 40;
    await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 20; i++) {
      await this.cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: x + (dx * i) / 20, y }],
      });
    }
    await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }

  async longPress(page: Page, target: Locator): Promise<void> {
    const box = (await target.boundingBox())!;
    const point = { x: box.x + 40, y: box.y + box.height / 2 };
    await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await page.waitForTimeout(700);
    await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }

  async release(): Promise<void> {
    await this.cdp.detach();
  }
}

const pill = (page: Page, merchant: string): Locator =>
  page.locator('app-txn-row', { hasText: merchant }).locator('app-status-pill');

test('gap alert, review, resolving with the missing charge, Splitwise status and the all-set screen', async ({
  page,
}) => {
  await setupFixtures(page);

  // Home: the gap alert strip (mockup 01).
  await expect(page.getByText('PKR 8,878.00 unaccounted')).toBeVisible();
  await expect(page.getByText('Between 25 Oct and 29 Oct')).toBeVisible();
  await settle(page);
  await page.screenshot({ path: 'test-results/screens/p3-home-gap.png' });

  // Review: exactly one gap, with the chain numbers from mockup 04.
  await page.getByRole('button', { name: 'Review' }).first().click();
  await expect(page.getByText('1 item needs a look before this cycle can close.')).toBeVisible();
  await expect(page.getByText('Possible missing charge')).toHaveCount(1);
  await expect(page.getByText('Expected after Aramco 262,455.27')).toBeVisible();
  await expect(page.getByText('Actual 253,577.27')).toBeVisible();
  await settle(page);
  await page.screenshot({ path: 'test-results/screens/p3-review.png' });

  // Add the missing charge on card 4894.
  await page.getByRole('button', { name: 'Add the missing charge' }).click();
  await expect(page.getByLabel('Amount (PKR)')).toHaveValue('8,878.00');
  await page.getByRole('radio', { name: /4894/ }).click();
  await page.getByLabel('Merchant').fill('Daewoo Express');
  await page.getByRole('button', { name: 'Save charge' }).click();
  await expect(page.getByText('Nothing needs a look right now.')).toBeVisible();
  await page.getByRole('button', { name: 'Home' }).click();
  await expect(page.getByText('PKR 8,878.00 unaccounted')).toHaveCount(0);

  // Card 9577: swipe right = Added, swipe left = Personal.
  await page.getByRole('button', { name: /Card 9577/ }).click();
  await page.waitForTimeout(700);
  const finger = await Finger.on(page);
  await finger.swipe(page.locator('app-txn-row', { hasText: 'Alpha Total Parco' }), 280);
  await expect(pill(page, 'Alpha Total Parco')).toHaveText('Added');
  await finger.swipe(page.locator('app-txn-row', { hasText: 'Health Zone' }), -280);
  await expect(pill(page, 'Health Zone')).toHaveText('Personal');
  await expect(pill(page, "Harry's Oven")).toHaveText('Pending');
  await expect(page.getByRole('tab', { name: 'Added 1' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to home' }).click();

  // Card 4894: long-press to multi-select, mark both Added → the all-set screen.
  await page.getByRole('button', { name: /Card 4894/ }).click();
  await page.waitForTimeout(700);
  await finger.longPress(page, page.locator('app-txn-row ion-item').first());
  await expect(page.getByText('1 selected')).toBeVisible();
  await page.locator('app-txn-row ion-item').nth(1).click();
  await expect(page.getByText('2 selected')).toBeVisible();
  await page.getByRole('button', { name: 'Added', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Card 4894 is all set' })).toBeVisible();
  await expect(page.getByText('2 of 2')).toBeVisible();
  await settle(page);
  await page.screenshot({ path: 'test-results/screens/p3-all-set.png' });
  await finger.release();
});

test('the all-set screen is refused while a gap is open', async ({ page }) => {
  await setupFixtures(page);
  await page.getByRole('button', { name: /Card 4894/ }).click();
  await page.getByRole('button', { name: /Paolas Cosa Nostra/ }).click();
  await page.getByRole('radio', { name: 'Added' }).click();
  await expect(page.getByText(/all in Splitwise — but 1 review item still open/)).toBeVisible();
  await expect(page.getByRole('heading', { name: /is all set/ })).toHaveCount(0);
});

test('Copy & open Splitwise copies the line and asks "Added it?"', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await setupFixtures(page);
  await page.getByRole('button', { name: /Card 7855/ }).click();
  await page.getByRole('button', { name: /Smash Burgers Fries/ }).click();
  await page.getByRole('button', { name: 'Copy & open Splitwise' }).click();
  await expect(page.getByText('Copied “Smash Burgers Fries · 2,981.40 · 29 Oct”')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('Smash Burgers Fries · 2,981.40 · 29 Oct');
  await page.getByRole('button', { name: 'Yes, mark Added' }).click();
  await expect(page.getByRole('radio', { name: 'Added' })).toHaveAttribute('aria-checked', 'true');
});
