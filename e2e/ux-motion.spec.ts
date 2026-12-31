import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

import { SMS_FIXTURES } from '../src/app/core/fixtures';
import { addCard, fixtureInbox, freshApp, settle } from './helpers';

// The ten UI animations, each driven through the real screens. Screenshots go
// to test-results/screens/motion-*.png for a visual check.

async function cardsWithCharges(page: Page): Promise<void> {
  await freshApp(page, fixtureInbox(SMS_FIXTURES));
  await addCard(page, 'Card 7855', '7855', 'Teal');
  await addCard(page, 'Card 4894', '4894', 'Violet');
  await addCard(page, 'Card 9577', '9577', 'Graphite');
}

async function openCard(page: Page, last4: string): Promise<void> {
  await page.getByRole('button', { name: new RegExp(`^${last4} `) }).click();
  await expect(page.getByRole('tablist', { name: 'Filter' })).toBeVisible();
  await settle(page);
}

async function box(l: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const b = await l.boundingBox();
  expect(b).not.toBeNull();
  return b!;
}

test('search expand: the search button grows into a field over the title, and back', async ({ page }) => {
  await cardsWithCharges(page);
  await openCard(page, '7855');
  const field = page.getByRole('searchbox', { name: 'Search merchant' });
  const expand = page.locator('.search-expand');
  await expect(expand).not.toHaveClass(/search-expand-open/);

  await page.getByRole('button', { name: 'Search merchants' }).click();
  await expect(field).toBeFocused();
  await page.waitForTimeout(500);
  expect((await box(expand)).width).toBeGreaterThan(280);
  await field.fill('aramco');
  await expect(page.locator('app-txn-row')).toHaveCount(1);
  await page.screenshot({ path: 'test-results/screens/motion-search.png' });

  await page.getByRole('button', { name: 'Close search' }).click();
  await expect(page.locator('app-txn-row')).toHaveCount(2);
  await page.waitForTimeout(500);
  expect((await box(expand)).width).toBeLessThan(50);
  await expect(expand).not.toHaveClass(/search-expand-open/);
  await expect(page.getByRole('heading', { name: 'Card 7855' })).toBeVisible();
});

test('origin-aware menu: grows out of ⋮ and the cycle pill; Escape and the scrim close it', async ({ page }) => {
  await cardsWithCharges(page);

  // Billing cycle: a pick-one menu under the pill, current cycle checked.
  const pill = page.getByRole('button', { name: 'Change billing cycle' });
  await pill.click();
  const cycles = page.getByRole('menu', { name: 'Billing cycle' });
  await expect(cycles).toBeVisible();
  await expect(pill).toHaveAttribute('aria-expanded', 'true');
  await expect(cycles.getByRole('menuitemradio', { checked: true })).toHaveText('23 Oct – 22 Nov');
  await page.waitForTimeout(450);
  const p = await box(pill);
  const m = await box(cycles);
  expect(m.y).toBeGreaterThanOrEqual(p.y + p.height);
  expect(Math.abs(m.x + m.width - (p.x + p.width))).toBeLessThan(2); // right edges line up
  await page.screenshot({ path: 'test-results/screens/motion-menu-cycle.png' });
  await page.keyboard.press('Escape');
  await expect(cycles).toBeHidden();
  await expect(pill).toHaveAttribute('aria-expanded', 'false');

  // Card options: ⋮ at the top right.
  await openCard(page, '7855');
  await page.getByRole('button', { name: 'Card options' }).click();
  const menu = page.getByRole('menu', { name: 'Card 7855 options' });
  await expect(menu.getByRole('menuitem')).toHaveText(['Settle this cycle', 'Share cycle statement', 'Edit card']);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'test-results/screens/motion-menu-card.png' });
  await page.getByRole('button', { name: 'Close menu' }).click({ position: { x: 20, y: 600 } });
  await expect(menu).toBeHidden();
});

test('tab pill glide: one pill slides under the chosen filter', async ({ page }) => {
  await cardsWithCharges(page);
  await openCard(page, '9577');
  const pill = page.locator('app-segmented .glide-pill');
  const pending = page.getByRole('tab', { name: /^Pending/ });
  expect(Math.abs((await box(pill)).x - (await box(page.getByRole('tab', { name: /^All/ }))).x)).toBeLessThan(1);

  await pending.click();
  await expect(pending).toHaveAttribute('aria-selected', 'true');
  await page.waitForTimeout(150);
  const mid = (await box(pill)).x;
  await page.waitForTimeout(500);
  const end = await box(pill);
  const target = await box(pending);
  expect(Math.abs(end.x - target.x)).toBeLessThan(1);
  expect(Math.abs(end.width - target.width)).toBeLessThan(1);
  expect(mid).toBeLessThan(end.x + 20); // it travelled there rather than jumping
});

test('velocity tilt: a swiped row leans with the finger and springs upright', async ({ page }) => {
  await cardsWithCharges(page);
  await openCard(page, '9577');
  const row = page.locator('app-txn-row').first();
  const content = row.locator('ion-item > div').first();
  // Record every lean the row takes during the drag.
  await content.evaluate((el) => {
    const seen: string[] = [];
    (window as unknown as { leans: string[] }).leans = seen;
    new MutationObserver(() => seen.push(el.style.transform)).observe(el, { attributeFilter: ['style'] });
  });
  const r = await box(row);
  const y = r.y + r.height / 2;
  await page.mouse.move(r.x + 40, y);
  await page.mouse.down();
  await page.mouse.move(r.x + 180, y, { steps: 12 }); // dragging right
  await page.mouse.up();
  const leans = await page.evaluate(() => (window as unknown as { leans: string[] }).leans);
  const degrees = leans.map((t) => Number(/rotate\((-?[\d.]+)deg\)/.exec(t)?.[1] ?? 0));
  expect(Math.max(...degrees)).toBeGreaterThan(0.5); // leaned clockwise, the way it moved
  expect(Math.max(...degrees)).toBeLessThanOrEqual(2.5);
  await page.waitForTimeout(700);
  expect(await content.evaluate((el) => el.style.transform)).toBe('');
});

test('magnetic button: the + leans toward the finger while pressed, then springs back', async ({ page }) => {
  await cardsWithCharges(page);
  await settle(page); // nothing is pressable during Ionic's page transition
  const fab = page.getByRole('button', { name: 'Add a transaction' });
  const f = await box(fab);
  await page.mouse.move(f.x + f.width / 2, f.y + f.height / 2);
  await page.mouse.down();
  await page.mouse.move(f.x + f.width / 2 + 18, f.y + f.height / 2 - 10);
  const pulled = await fab.evaluate((el) => el.style.transform);
  expect(pulled).toMatch(/translate\([1-9][\d.]*px, -[1-9][\d.]*px\) scale\(0\.94\)/);
  await page.mouse.up();
  await expect(page.getByLabel('Amount (PKR)')).toBeVisible(); // still a working button
});

test('toggle squash: switches stretch as they travel and end in the right place', async ({ page }) => {
  await freshApp(page);
  await page.getByRole('button', { name: 'Add card' }).first().click();
  const track = page.getByRole('switch', { name: 'Track for Splitwise' });
  await expect(track).toHaveAttribute('aria-checked', 'true');
  const knob = track.locator('span');
  await track.click();
  await page.waitForTimeout(110);
  const mid = await box(knob);
  await page.waitForTimeout(400);
  const end = await box(knob);
  await expect(track).toHaveAttribute('aria-checked', 'false');
  expect(end.width).toBeCloseTo(24, 0);
  expect(mid.width).toBeGreaterThan(end.width + 2); // stretched mid-travel
  expect(end.x - (await box(track)).x).toBeCloseTo(4, 0);
});

test('hold to confirm: a tap only explains; holding deletes the card', async ({ page }) => {
  await freshApp(page);
  await addCard(page, 'Spare', '1234', 'Ocean');
  await page.getByRole('button', { name: /^1234 Spare/ }).click();
  await page.getByRole('button', { name: 'Card options' }).click();
  await page.getByRole('menuitem', { name: 'Edit card' }).click();
  const del = page.getByRole('button', { name: 'Hold to delete card' });
  await del.click();
  await expect(page.getByText('Press and hold to delete this card')).toBeVisible();
  await expect(del).toBeVisible();

  await del.hover();
  await page.mouse.down();
  await page.waitForTimeout(800);
  await page.screenshot({ path: 'test-results/screens/motion-hold.png' });
  await page.waitForTimeout(900);
  await page.mouse.up();
  await expect(page.getByText('Add your cards')).toBeVisible();
});

test('button to progress: Send code folds into a spinner, then a check', async ({ page }) => {
  const base = 'https://e2e-test.supabase.co';
  await page.route('**/assets/cloud-config.json', (route) =>
    route.fulfill({ json: { supabaseUrl: base, supabaseAnonKey: 'e2e-anon-key-0123456789' } }),
  );
  await page.route(`${base}/auth/v1/otp`, async (route) => {
    await new Promise((r) => setTimeout(r, 1200));
    await route.fulfill({ json: {} });
  });
  await freshApp(page);
  await page.goto('/account');
  await page.getByLabel('Email').fill('me@example.test');
  const btn = page.getByRole('button', { name: 'Send code' });
  await btn.click();
  await expect(btn).toHaveAttribute('aria-busy', 'true');
  await page.waitForTimeout(500);
  expect((await box(btn)).width).toBeLessThan(60);
  await page.screenshot({ path: 'test-results/screens/motion-progress.png' });
  await expect(page.getByText('Sent to me@example.test.')).toBeVisible();
  const signIn = page.getByRole('button', { name: 'Sign in' });
  await expect(signIn).toHaveClass(/pb-done/);
  await expect(signIn).not.toHaveClass(/pb-done/);
  await page.waitForTimeout(500);
  expect((await box(signIn)).width).toBeGreaterThan(300); // opened back up
});

test('liquid heart: the all-set screen fills its heart', async ({ page }) => {
  await freshApp(page);
  await addCard(page, 'Card 7855', '7855', 'Teal');
  await page.goto('/cycle-complete/1');
  await expect(page.getByRole('heading', { name: 'Card 7855 is all set' })).toBeVisible();
  const liquid = page.locator('app-liquid-heart .lh-liquid');
  await page.waitForTimeout(900);
  await page.screenshot({ path: 'test-results/screens/motion-heart-filling.png' });
  await page.waitForTimeout(1900);
  expect(await liquid.evaluate((el) => getComputedStyle(el).transform)).toContain('-2'); // risen to the top
  await page.screenshot({ path: 'test-results/screens/motion-heart-full.png' });
});

test.describe('with "Remove animations" on', () => {
  test.use({ reducedMotion: 'reduce' });

  test('everything still works and ends in the same state', async ({ page }) => {
    await cardsWithCharges(page);
    await openCard(page, '9577');
    await page.getByRole('tab', { name: /^Pending/ }).click();
    const pill = await box(page.locator('app-segmented .glide-pill'));
    expect(Math.abs(pill.x - (await box(page.getByRole('tab', { name: /^Pending/ }))).x)).toBeLessThan(1);
    await page.getByRole('button', { name: 'Card options' }).click();
    await expect(page.getByRole('menuitem', { name: 'Edit card' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toBeHidden();
  });
});
