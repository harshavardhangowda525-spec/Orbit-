import { expect, type Page } from '@playwright/test';

/** The shortest way through setting up a shop. */
export async function newShop(page: Page) {
  await page.locator('[data-type="salon"]').click();
  await page.getByTestId('type-continue').click();
  await page.getByRole('button', { name: 'Type it myself' }).click();
  await page.getByLabel('Business name').fill('Dex Salon');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Looks right' }).click();
  await expect(page.getByRole('heading', { name: 'When are you open?' })).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Go live' }).click();
  await expect(page.getByRole('link', { name: 'Open Orbit' })).toBeVisible();
}
