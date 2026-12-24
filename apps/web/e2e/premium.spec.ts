import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { SEED, signIn } from './helpers';

/** The premium touches (bending bar, glass menu, stretchy tabs, receipt, hold to confirm) and deleting an account. */
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);
const hold = async (page: Page, ms: number) => {
  const b = (await page.getByTestId('hold-confirm').boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(ms);
};

const ADMIN_DB = process.env.DATABASE_ADMIN_URL ?? 'postgres://orbit_admin:orbit_admin_dev@localhost:5432/orbit';
/** Glow Studio on this plan, with no upgrade celebration waiting. */
const setPlan = (code: 'free' | 'plus') => execFileSync('psql', [ADMIN_DB, '-v', 'ON_ERROR_STOP=1', '-tAc',
  `UPDATE businesses SET plan_id = (SELECT id FROM plans WHERE code = '${code}') WHERE slug = 'glow-studio'; DELETE FROM plan_changes WHERE business_id = (SELECT id FROM businesses WHERE slug = 'glow-studio')`]);

test.use({ viewport: { width: 390, height: 844 } });

test('the tab bar bends under the thumb and springs flat again', async ({ page }) => {
  await signIn(page, SEED.salon);
  const glass = page.getByTestId('bend-glass');
  await expect(glass).toBeVisible();
  const shape = () => glass.evaluate((e) => (e as HTMLElement).style.clipPath);
  await expect.poll(shape).toContain('path(');
  const flat = await shape();
  const bar = (await page.getByTestId('tab-bar').boundingBox())!;
  await page.mouse.move(bar.x + bar.width * 0.3, bar.y + bar.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(260);
  expect(await shape()).not.toBe(flat);
  await shot(page, 'bend');
  await page.mouse.up();
  await expect.poll(shape).toBe(flat);
  // A tap still opens the tab, and the highlight stretches between tabs there.
  await page.locator('.tab[data-nav="inbox"]').click();
  await expect(page.getByTestId('inbox')).toBeVisible();
  const pill = page.getByTestId('inbox').getByTestId('seg-pill');
  const from = (await pill.boundingBox())!;
  // Watch every frame: one reading at a fixed moment can miss the stretch on a busy machine.
  const widest = pill.evaluate((e) => new Promise<number>((done) => {
    const t0 = performance.now();
    let max = 0;
    const look = () => { max = Math.max(max, e.getBoundingClientRect().width); if (performance.now() - t0 < 1500) requestAnimationFrame(look); else done(max); };
    look();
  }));
  await page.locator('[data-seg="leads"]').click();
  expect(await widest).toBeGreaterThan(from.width * 1.3);
  await shot(page, 'stretch');
  await expect.poll(async () => Math.abs((await pill.boundingBox())!.width - from.width)).toBeLessThan(2);
});

test('the menu opens over the page; the close button and the phone’s own Back both shut it', async ({ page }) => {
  await signIn(page, SEED.salon);
  await page.getByTestId('me-button').first().click();
  const card = page.getByTestId('more-card');
  await expect.poll(async () => Math.round((await card.boundingBox())!.x)).toBe(0);
  await expect(card).toContainText('Glow Studio');
  await shot(page, 'menu');
  await card.getByRole('button', { name: 'Close' }).click();
  await expect(card).toHaveCount(0);
  await page.getByTestId('me-button').first().click();
  await expect(card).toBeVisible();
  await page.goBack();
  await expect(card).toHaveCount(0);
  await expect(page.getByTestId('pulse')).toBeVisible();
});

test('deleting an account: letting go early does nothing, holding removes it and signs out', async ({ page }) => {
  const email = `leaving${Date.now()}@example.com`;
  await signIn(page, email);
  await page.goto('/account');
  await shot(page, 'account');
  const file = page.waitForEvent('download');
  await page.getByTestId('account-export').click();
  expect((await file).suggestedFilename()).toBe('orbit-my-data.json');
  await page.getByTestId('account-delete').click();
  await expect(page.getByTestId('hold-dialog')).toBeVisible();
  await hold(page, 500);
  await shot(page, 'hold');
  await page.mouse.up();
  await page.waitForTimeout(900);
  await expect(page.getByTestId('hold-dialog')).toBeVisible();
  await hold(page, 1300);
  await page.mouse.up();
  await page.waitForURL(/\/login/);
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password').fill('test-password-123');
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page.getByText('That email and password do not match')).toBeVisible();
});

test.afterAll(() => { if (process.env.E2E_BILLING_TEST_MODE) setPlan('plus'); /* as seeded */ });

test('a paid plan prints a receipt', async ({ page }) => {
  test.skip(!process.env.E2E_BILLING_TEST_MODE, 'API not started with ORBIT_BILLING_MODE=test');
  setPlan('free');
  await signIn(page, SEED.salon);
  await page.goto('/bridge?view=plan');
  await page.locator('[data-pick="pro"]').click();
  await page.locator('.plan-card[data-plan="pro"] button').click();
  await page.locator('input[name="billing-period"][value="monthly"]').check();
  await page.locator('.billing-period-dialog button[type="submit"]').click();
  await page.getByTestId('test-pay').click();
  const r = page.getByTestId('receipt');
  await expect(r).toContainText('Printing your receipt');
  await page.waitForTimeout(1100);
  await shot(page, 'receipt-mid');
  await expect(r).toContainText('Payment complete');
  await expect(r).toContainText('no money moved');
  await page.waitForTimeout(500);
  await shot(page, 'receipt');
  await page.getByTestId('receipt-close').click();
  await expect(r).toHaveCount(0);
  await expect(page.getByTestId('plan-ok')).toContainText('Welcome to');
});
