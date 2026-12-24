import { test, expect } from '@playwright/test';
import { midRangePhone, signIn } from './helpers';

test('a new owner sets up Orbit on a phone in under 2 minutes', async ({ page }) => {
  await midRangePhone(page);
  const email = `new${Date.now()}@example.com`;
  const started = Date.now();

  await signIn(page, email);
  await expect(page.getByRole('heading', { name: 'What do you run?' })).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Step 1 of 5' })).toBeVisible();
  await page.locator('[data-type="salon"]').click();
  await page.getByTestId('type-continue').click();

  await expect(page.getByRole('heading', { name: 'Find your shop' })).toBeVisible();
  await page.getByRole('button', { name: 'Type it myself' }).click();
  await page.getByLabel('Business name').fill('Sunrise Salon');
  await page.getByLabel('Business phone or WhatsApp').fill('98450 12345');
  await page.getByRole('button', { name: 'Continue' }).click();

  // The usual services are filled in; one tap changes a price.
  await expect(page.getByRole('heading', { name: 'Check your prices' })).toBeVisible();
  const first = page.getByTestId('ob-services').getByRole('button').first();
  await first.click();
  await page.getByLabel('Price (₹)').fill('250');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(first).toContainText('₹250');
  await page.getByRole('button', { name: 'Looks right' }).click();

  await expect(page.getByRole('heading', { name: 'When are you open?' })).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page.getByRole('heading', { name: 'Who takes bookings?' })).toBeVisible();
  await expect(page.locator('[data-mode="builtin"]')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Go live' }).click();

  await expect(page.getByRole('heading', { name: 'Sunrise Salon is live' })).toBeVisible();
  const elapsed = (Date.now() - started) / 1000;
  console.log(`Onboarding completed in ${elapsed.toFixed(1)}s (automated, throttled phone)`);
  expect(elapsed).toBeLessThan(120);

  await expect(page.getByTestId('public-link')).toContainText('/sunrise-salon');
  await page.screenshot({ path: 'test-results/onboarding-live.png', fullPage: true });
  await page.getByTestId('live-qr').click();
  await expect(page.getByTestId('qr-sheet').locator('.qr svg')).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();

  // Autosave + resume: a reload lands back on the live screen, not the start.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sunrise Salon is live' })).toBeVisible();

  await page.getByRole('link', { name: 'Open Orbit' }).click();
  await expect(page.getByTestId('pulse')).toBeVisible();
  await expect(page.getByTestId('needs-empty')).toHaveText(/Nothing needs you/);
  await expect(page.getByTestId('feed')).toContainText('Sunrise Salon is live on Orbit');

  // The public page works for customers.
  const href = await page.request.get(`/sunrise-salon`);
  expect(href.ok()).toBeTruthy();
});

test('resume works mid-way through onboarding', async ({ page }) => {
  const email = `resume${Date.now()}@example.com`;
  await signIn(page, email);
  await page.locator('[data-type="gym"]').click();
  await page.getByTestId('type-continue').click();
  await page.getByRole('button', { name: 'Type it myself' }).click();
  await page.getByLabel('Business name').fill('Peak Fitness');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Check your prices' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Check your prices' })).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByLabel('Business name')).toHaveValue('Peak Fitness');
});
