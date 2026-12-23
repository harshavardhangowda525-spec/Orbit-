import { test, expect, type Page } from '@playwright/test';
import { SEED, SEED_PASSWORD, signIn } from './helpers';

/** The server is asleep: nothing answers until `wake()`, as on hosting that sleeps when idle. */
async function asleep(page: Page) {
  let up = false;
  await page.route(/localhost:4000/, (r) => (up ? r.continue() : r.abort('connectionrefused')));
  return () => { up = true; };
}

test.use({ viewport: { width: 390, height: 844 } });

test('logging in while the server sleeps: it says so, wakes, and finishes the sign-in by itself', async ({ page }) => {
  const wake = await asleep(page);
  await page.goto('/login');
  await expect(page.getByTestId('wake-notice')).toContainText('Waking Orbit up');
  await page.getByLabel('Email address').fill(SEED.salon);
  await page.getByLabel('Password').fill(SEED_PASSWORD);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page.locator('.lg-btn')).toContainText('Waking Orbit up');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/wake.png` });
  await expect(page.locator('.lg-err')).toHaveCount(0);
  wake();
  await page.waitForURL(/\/bridge/);
  await expect(page.getByTestId('pulse')).toBeVisible();
  await expect(page.getByTestId('wake-notice')).toHaveCount(0);
});

test('opening the app while the server sleeps keeps the owner signed in', async ({ page }) => {
  await signIn(page, SEED.salon);
  await expect(page.getByTestId('pulse')).toBeVisible();
  const wake = await asleep(page);
  await page.goto('/bridge');
  await expect(page.getByTestId('wake-notice')).toBeVisible();
  wake();
  await expect(page.getByTestId('pulse')).toBeVisible({ timeout: 12_000 });
  await expect(page).toHaveURL(/\/bridge/);
});

test('an awake server shows no notice', async ({ page }) => {
  await page.goto('/login');
  await page.waitForTimeout(3500);
  await expect(page.getByTestId('wake-notice')).toHaveCount(0);
});
