import { expect, test } from '@playwright/test';
import type { Page, Route } from '@playwright/test';

import { addCard, freshApp, settle } from './helpers';

// v2 phase 1 through the real screens: bank + type on Add card, and the
// Account screen's sign-in and first sync. The Supabase project is faked with
// page.route, so nothing leaves the machine.

const SUPABASE = 'https://e2e-test.supabase.co';
const USER = '11111111-1111-4111-8111-111111111111';

interface Fake {
  uploads: Record<string, Record<string, unknown>[]>;
  requests: string[];
}

async function fakeCloud(page: Page): Promise<Fake> {
  const fake: Fake = { uploads: {}, requests: [] };
  await page.route('**/assets/cloud-config.json', (route) =>
    route.fulfill({ json: { supabaseUrl: SUPABASE, supabaseAnonKey: 'e2e-anon-key-0123456789' } }),
  );
  await page.route(`${SUPABASE}/**`, async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    fake.requests.push(`${req.method()} ${url.pathname}`);
    if (url.pathname === '/auth/v1/otp') {
      return route.fulfill({ json: {} });
    }
    if (url.pathname === '/auth/v1/verify') {
      const body = req.postDataJSON() as { token: string };
      return body.token === '123456'
        ? route.fulfill({
            json: {
              access_token: 'a',
              refresh_token: 'r',
              expires_in: 3600,
              user: { id: USER, email: 'me@example.test' },
            },
          })
        : route.fulfill({ status: 403, json: { msg: 'Token has expired or is invalid' } });
    }
    if (url.pathname.startsWith('/rest/v1/') && req.method() === 'POST') {
      const table = url.pathname.replace('/rest/v1/', '');
      fake.uploads[table] = [...(fake.uploads[table] ?? []), ...(req.postDataJSON() as Record<string, unknown>[])];
      return route.fulfill({ status: 201, body: '' });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      return route.fulfill({ json: [] });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  return fake;
}

test('Add card files a card under a bank and type; cards of one bank can share a limit', async ({ page }) => {
  await freshApp(page);
  await addCard(page, 'Card 7855', '7855', 'Teal'); // defaults: BOP, Credit

  await page.getByRole('button', { name: 'Add card' }).first().click();
  await page.getByLabel('Holder name').fill('Me');
  await page.getByLabel('Last 4 digits').fill('2222');
  await expect(page.getByText('Shares a limit with Card 7855')).toBeVisible();
  await page.getByRole('radio', { name: 'HBL' }).click();
  await page.getByRole('radio', { name: 'Debit' }).click();
  await expect(page.getByText(/Shares a limit/)).toHaveCount(0);
  await page.getByRole('radio', { name: 'Indigo' }).click();
  await settle(page);
  await page.screenshot({ path: 'test-results/screens/v2-add-card.png' });
  await page.getByRole('button', { name: 'Save card' }).click();
  await expect(page.getByRole('button', { name: /^2222 Me/ })).toBeVisible();

  // Reopen: the card remembers its bank and type.
  await page.getByRole('button', { name: /^2222 Me/ }).click();
  await page.getByRole('button', { name: 'Card options' }).click();
  await page.getByRole('menuitem', { name: 'Edit card' }).click();
  await expect(page.getByRole('radio', { name: 'HBL' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('radio', { name: 'Debit' })).toHaveAttribute('aria-checked', 'true');
});

test('without a cloud project the app stays offline-only', async ({ page }) => {
  await page.route('**/assets/cloud-config.json', (route) => route.fulfill({ status: 404, body: '' }));
  await freshApp(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('button', { name: /Account & sync/ })).toContainText('Off');
  await page.getByRole('button', { name: /Account & sync/ }).click();
  await expect(page.getByText("Cloud sync isn't set up")).toBeVisible();
});

test('sign in with an emailed code, then the phone uploads its cards and charges', async ({ page }) => {
  const fake = await fakeCloud(page);
  await freshApp(page);
  await addCard(page, 'Card 7855', '7855', 'Teal');
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('button', { name: /Account & sync/ })).toContainText('Sign in');
  await page.getByRole('button', { name: /Account & sync/ }).click();

  await page.getByLabel('Email').fill('me@example.test');
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByText('Sent to me@example.test.')).toBeVisible();
  await settle(page);
  await page.screenshot({ path: 'test-results/screens/v2-account-code.png' });

  await page.getByLabel('Code').fill('000000');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText('Token has expired or is invalid');

  await page.getByLabel('Code').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('me@example.test')).toBeVisible();
  await expect(page.getByText('Up to date')).toBeVisible();
  await settle(page);
  await page.screenshot({ path: 'test-results/screens/v2-account-signed-in.png' });

  expect(fake.uploads['card_accounts']).toEqual([
    expect.objectContaining({ bank_id: 'bop', type: 'credit', statement_day: 22 }),
  ]);
  expect(fake.uploads['cards']).toEqual([expect.objectContaining({ last4: '7855', holder_name: 'Card 7855' })]);
  // First sync pulls before it pushes, so nothing is stored twice.
  const firstPush = fake.requests.findIndex((r) => r.startsWith('POST /rest/v1/'));
  expect(fake.requests.slice(0, firstPush).some((r) => r.startsWith('GET /rest/v1/'))).toBe(true);

  // Signed in survives a reload; signing out keeps the data.
  await page.reload();
  await expect(page.getByText('me@example.test')).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.locator('ion-alert').getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByLabel('Email')).toBeVisible();
  await page.goto('/home');
  await expect(page.getByText('Card 7855')).toBeVisible();
});
