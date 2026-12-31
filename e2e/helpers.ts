import type { Page } from '@playwright/test';

/**
 * The fixtures are October 2026 SMS. Tests run with the phone's clock on this
 * day, so the default billing cycle (23 Oct – 22 Nov) contains them whatever
 * the real date is. Time still moves forward from here.
 */
export const TEST_NOW = new Date('2026-11-08T10:00:00+05:00');

/**
 * Start from an empty browser database. `inbox` is the fake SMS inbox the web
 * plugin serves; it must exist before the first sync, as on a real phone.
 */
export async function freshApp(page: Page, inbox: unknown[] = []): Promise<void> {
  await page.clock.install({ time: TEST_NOW });
  await page.goto('/');
  await page.evaluate((json) => {
    localStorage.clear();
    localStorage.setItem('cardkhata-dev-inbox', json);
  }, JSON.stringify(inbox));
  await page.goto('/home');
  await page.waitForSelector('text=Cards');
}

export async function addCard(page: Page, holder: string, last4: string, colour: string): Promise<void> {
  await page.getByRole('button', { name: 'Add card' }).first().click();
  await page.getByLabel('Holder name').fill(holder);
  await page.getByLabel('Last 4 digits').fill(last4);
  await page.getByRole('radio', { name: colour }).click();
  await page.getByRole('button', { name: 'Save card' }).click();
  await page.waitForSelector(`text=${holder}`);
}

export async function addCharge(
  page: Page,
  last4: string,
  amount: string,
  merchant: string,
  date: string,
): Promise<void> {
  await page.getByRole('button', { name: 'Add a transaction' }).click();
  await page.getByRole('radio', { name: new RegExp(last4) }).click();
  await page.getByLabel('Amount (PKR)').fill(amount);
  await page.getByLabel('Merchant').fill(merchant);
  await page.getByLabel('Date').fill(date);
  await page.getByRole('button', { name: 'Save charge' }).click();
  await page.waitForSelector('text=Cycle total');
}

/** Let Ionic's page transition (≈500 ms) finish before a screenshot. */
export async function settle(page: Page): Promise<void> {
  await page.waitForTimeout(700);
}

/** The six PLAN.md fixtures as a fake inbox, timestamped in the order the bank sent them. */
export function fixtureInbox(fixtures: readonly string[]): unknown[] {
  const times = [
    Date.UTC(2026, 9, 29, 15, 30),
    Date.UTC(2026, 9, 29, 9, 0),
    Date.UTC(2026, 9, 25, 16, 0),
    Date.UTC(2026, 9, 25, 12, 0),
    Date.UTC(2026, 9, 25, 11, 0),
    Date.UTC(2026, 9, 25, 10, 0),
  ];
  return fixtures.map((body, i) => ({
    androidId: String(100 + i),
    address: 'BOP',
    body,
    sentAt: times[i] - 5000,
    receivedAt: times[i],
  }));
}
