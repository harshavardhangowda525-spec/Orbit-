import { expect, test, type Page } from '@playwright/test';
import { SEED, signIn } from './helpers';

/** A real JPEG of one colour, made by the browser itself. */
const jpeg = async (page: Page, colour: string) => Buffer.from(await page.evaluate((c) => {
  const x = document.createElement('canvas');
  x.width = 600;
  x.height = 700;
  const g = x.getContext('2d')!;
  g.fillStyle = c;
  g.fillRect(0, 0, 600, 700);
  return x.toDataURL('image/jpeg').split(',')[1];
}, colour), 'base64');

test('Muse: photos in, posts made, changed, approved, undone and stopped; bookings from the link are counted', async ({ page, request }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await signIn(page, SEED.salon);

  // From the menu.
  await page.getByTestId('open-more').or(page.locator('.me-btn')).first().click();
  await page.locator('.more-item[data-nav="posts"]').click();
  await expect(page.getByTestId('muse-week')).toBeVisible();

  // The owner's own photo.
  await page.getByRole('link', { name: 'Add photos' }).click();
  await page.getByTestId('add-photos').setInputFiles([{ name: 'a.jpg', mimeType: 'image/jpeg', buffer: await jpeg(page, '#c86a86') }]);
  await expect(page.getByTestId('photo-tile')).toHaveCount(1);
  await page.getByTestId('ask-photo').first().setInputFiles([{ name: 'b.jpg', mimeType: 'image/jpeg', buffer: await jpeg(page, '#1c1c22') }]);
  await expect(page.getByText('Thank you. Muse will use it in your posts.')).toBeVisible();
  await expect(page.getByTestId('photo-tile')).toHaveCount(2);
  await page.getByRole('link', { name: 'Back' }).click();

  await page.getByTestId('muse-make').click();
  await expect(page.getByTestId('muse-banner')).toContainText('posts are ready');
  const total = await page.getByTestId('week-post').count();
  expect(total).toBeGreaterThanOrEqual(2);

  // Needs you says so too, and opens the pile.
  await page.goto('/bridge');
  await expect(page.locator('[data-card-type="muse_posts"]').first()).toContainText('ready to approve');
  await page.goto('/muse');
  await page.getByTestId('muse-banner').click();
  await expect(page.getByText(`1 of ${total} this week`)).toBeVisible();

  // Change: other words, then back on the same post.
  await page.getByTestId('post-change').click();
  await page.getByRole('button', { name: 'Shorter' }).click();
  await page.getByLabel('Words', { exact: true }).fill('My own words for this one.');
  await page.getByLabel('Words on the picture').fill('Come in\nthis week');
  await expect(page.getByRole('link', { name: /Instagram.*Connect/ })).toBeVisible();
  await page.getByTestId('post-save').click();
  await expect(page.getByTestId('review-card')).toContainText('My own words for this one.');
  await expect(page.getByTestId('post-picture')).toHaveAttribute('aria-label', /Come in this week/);

  // Approve, undo, approve again. The rest are skipped.
  await page.getByTestId('post-approve').click();
  await expect(page.getByRole('status').filter({ hasText: 'Approved for' })).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByTestId('review-card')).toContainText('My own words for this one.');
  await page.getByTestId('post-approve').click();
  for (let n = 2; n <= total; n++) {
    await expect(page.getByText(`${n} of ${total} this week`)).toBeVisible();
    await page.getByTestId('post-skip').click();
  }
  await expect(page.getByTestId('review-done')).toContainText('1 post is planned');

  // The saved picture is the one that was drawn; the owner can still stop it.
  await page.getByRole('link', { name: 'See the week' }).click();
  await page.getByTestId('week-post').click();
  await expect(page.locator('img.mu-pic')).toBeVisible();
  expect(await page.locator('img.mu-pic').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(1080);
  await page.getByTestId('post-shared').click();
  await expect(page.getByTestId('post-shared')).toHaveCount(0);

  // A customer books from the post's link.
  const API = process.env.API_URL ?? 'http://localhost:4000';
  const biz = await (await request.get(`${API}/public/businesses/glow-studio`)).json();
  const svc = biz.services.find((s: any) => s.durationMin > 0);
  const slots = await (await request.get(`${API}/public/businesses/glow-studio/slots?serviceId=${svc.id}&days=7`)).json();
  const booked = await request.post(`${API}/public/businesses/glow-studio/bookings`, { data: { serviceId: svc.id, start: slots[slots.length - 1].start, name: 'From Insta', phone: '9811122233', ref: 'ig' } });
  expect(booked.ok()).toBe(true);
  await page.goto('/muse/results');
  await expect(page.getByTestId('muse-results')).toContainText('1 booking');
  await expect(page.getByTestId('muse-results')).toContainText('/glow-studio?p=ig');
  expect(errors).toEqual([]);
});
