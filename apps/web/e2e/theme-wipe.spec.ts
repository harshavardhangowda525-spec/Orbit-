import { expect, test } from '@playwright/test';
import { SEED, signIn } from './helpers';

/**
 * The theme wipe must start on the tap, not after the server saves: on a slow
 * network the owner otherwise sees a frozen screen and no colour spread.
 */
test('a tapped theme spreads in at once, even when saving is slow', async ({ page }) => {
  await signIn(page, SEED.gym); // not the salon: other tests change its theme in parallel
  await page.goto('/bridge?view=details');
  const panel = page.getByTestId('appearance-panel');
  await expect(panel).toBeVisible();

  const shell = page.locator('.br[data-theme]');
  const before = await shell.getAttribute('data-theme');
  const target = before === 'space' ? 'light' : 'space';

  // Saving takes 3 seconds, like a sleepy server.
  await page.route('**/experience/appearance', async (route) => {
    if (route.request().method() === 'PATCH') await new Promise((r) => setTimeout(r, 3000));
    await route.continue();
  });

  const t0 = Date.now();
  await page.getByTestId(`theme-${target}`).click();
  await expect(shell).toHaveAttribute('data-theme', target, { timeout: 800 });
  expect(Date.now() - t0).toBeLessThan(800);
  await page.screenshot({ path: test.info().outputPath('mid-wipe.png') });

  // The toast confirms once the save lands, and the theme stays.
  await expect(page.getByText(/Theme set|theme/i).first()).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(500);
  await expect(shell).toHaveAttribute('data-theme', target);

  // Put it back so other tests start from the seeded theme.
  await page.unroute('**/experience/appearance');
  await page.getByTestId(`theme-${before ?? 'liquid'}`).click();
  await expect(shell).toHaveAttribute('data-theme', before ?? 'liquid');
});
