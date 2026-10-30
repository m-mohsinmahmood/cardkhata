import type { Page } from '@playwright/test';

/** Start from an empty browser database. */
export async function freshApp(page: Page): Promise<void> {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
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
