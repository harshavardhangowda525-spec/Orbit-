import { test, expect } from '@playwright/test';
import { midRangePhone, signIn, SEED } from './helpers';

const API = process.env.API_URL ?? 'http://localhost:4000';

test('The Bridge renders seeded data on a mid-range phone in under 2 seconds', async ({ page }) => {
  await signIn(page, SEED.salon);
  await expect(page.getByTestId('pulse')).toBeVisible();

  await midRangePhone(page);
  const started = Date.now();
  await page.goto('/bridge');
  await expect(page.getByTestId('needs-you')).toBeVisible();
  await expect(page.getByTestId('feed')).toContainText('Aria booked 3 appointments');
  const elapsed = Date.now() - started;
  console.log(`The Bridge rendered with data in ${elapsed} ms (4x CPU slowdown, 4G)`);
  expect(elapsed).toBeLessThan(2000);

  await expect(page.getByTestId('greeting')).toBeVisible();
  await expect(page.getByTestId('me-button').first()).toHaveAttribute('aria-label', /Meera/);
  await expect(page.getByTestId('pulse-score')).toContainText(/\d+/);
  await expect(page.getByTestId('needs-count')).toHaveText('2 decisions');
  await expect(page.locator('[data-card-type="discount"]')).toContainText('Priya asked for a discount. Offer 10%?');
  await expect(page.getByTestId('earnings')).toContainText('₹');
  // Live Crew activity drives the ticker.
  await expect(page.getByTestId('ticker')).toContainText(/Aria is replying to Pooja|Nudge is sending reminders/);

  // Expand a grouped feed line.
  await page.getByRole('button', { name: /Aria booked 3 appointments/ }).click();
  await expect(page.getByTestId('feed')).toContainText('Aria booked Anil for a haircut');

  // One-tap decision: the next card pops in and the counts update.
  await page.locator('[data-card-type="discount"]').getByRole('button', { name: 'Yes' }).click();
  await expect(page.getByTestId('needs-count')).toHaveText('1 decision');
  await expect(page.locator('[data-card-type="review_reply"]')).toContainText('Bad review from Rahul');
  await expect(page.locator('.tiles.phone [data-testid="tile-need-you"]')).toContainText('1');

  // Language switch re-renders everything.
  // The language lives on its own page, "Look and language".
  await page.goto('/bridge?view=look');
  await page.getByRole('button', { name: /ಕನ್ನಡ/ }).click();
  await expect(page.getByRole('button', { name: /हिन्दी/ })).toBeVisible();
  await page.goto('/bridge');
  await expect(page.getByText('ನಿಮ್ಮ ಅಗತ್ಯವಿದೆ')).toBeVisible();
  await page.goto('/bridge?view=look');
  await page.getByRole('button', { name: /English/ }).click();
  await page.goto('/bridge');
  await expect(page.getByTestId('pulse')).toBeVisible();

  // Tapping an agent in the orbit opens it in the Crew view.
  // Agents keep orbiting (never "stable" for Playwright), so tap without waiting for stillness.
  await page.getByRole('button', { name: /^Vox:/ }).click({ force: true });
  await expect(page.getByRole('heading', { name: 'Vox', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Unlock on Pro' })).toBeVisible();
});

test('new activity arrives live over WebSocket without reloading', async ({ page, request }) => {
  await signIn(page, SEED.salon);
  await expect(page.getByTestId('feed')).toBeVisible();
  const r = await page.evaluate(() => ({ token: localStorage.getItem('orbit.token'), business: localStorage.getItem('orbit.business') }));
  const cal = await request.get(`${API}/calendar`, { headers: { authorization: `Bearer ${r.token}`, 'x-business-id': r.business! } });
  const svc = (await cal.json()).services.find((s: any) => s.name === 'Haircut');
  const slots = await request.get(`${API}/slots?serviceId=${svc.id}&days=7`, { headers: { authorization: `Bearer ${r.token}`, 'x-business-id': r.business! } });
  const slot = (await slots.json()).at(-1);
  const created = await request.post(`${API}/bookings`, {
    headers: { authorization: `Bearer ${r.token}`, 'x-business-id': r.business! },
    data: { serviceId: svc.id, staffId: slot.staffId, start: slot.start, name: 'Live Test', phone: '9811144401' },
  });
  expect(created.ok()).toBeTruthy();
  await expect(page.getByTestId('feed')).toContainText('Live was booked for Haircut', { timeout: 5000 });
});

test('desktop: decisions beside the day at a glance, Ask Orbit on top, nothing wider than the screen', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-IN', timezoneId: 'Asia/Kolkata' });
  const page = await ctx.newPage();
  await signIn(page, SEED.salon);
  await expect(page.getByTestId('pulse')).toBeVisible();
  const hero = (await page.getByTestId('pulse').boundingBox())!;
  const needs = (await page.getByTestId('needs-you').boundingBox())!;
  const tiles = (await page.getByTestId('tiles').boundingBox())!;
  const nav = (await page.getByTestId('app-nav').boundingBox())!;
  // Side menu, then what needs the owner, then the Pulse with the day's numbers under it.
  expect(nav.x + nav.width).toBeLessThan(needs.x);
  expect(needs.x + needs.width).toBeLessThan(hero.x);
  expect(tiles.y).toBeGreaterThanOrEqual(hero.y + hero.height);
  expect(tiles.y + tiles.height).toBeLessThan(900);
  // Ask Orbit is at the top of every page.
  const bar = (await page.getByTestId('command-bar').boundingBox())!;
  expect(bar.y + bar.height).toBeLessThan(hero.y + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1440);
  // "/" jumps to it.
  await page.keyboard.press('/');
  await expect(page.getByTestId('command-bar').locator('input')).toBeFocused();
  await ctx.close();
});

test('asking Orbit shows each step, opens the screen, and answers', async ({ page }) => {
  await signIn(page, SEED.salon);
  // On a phone, Ask Orbit opens from the round button beside the tab bar.
  await page.getByTestId('ask-orbit').click();
  const bar = page.locator('[data-testid="command-bar"]:visible');
  await bar.getByRole('textbox').fill('show my customers');
  await bar.getByRole('button', { name: 'Send' }).click();
  const reply = page.locator('[data-testid="orbit-reply"]:visible');
  await expect(reply).toContainText('Opening Customers');
  await expect(reply).toContainText('Looking up customers');
  await expect(reply).toContainText('Here are your customers');
  // Orbit switched the screen in front of the owner, and the answer stayed on screen.
  await expect(page.getByRole('heading', { name: 'Customers' })).toBeVisible();
});

/**
 * Sliding along the tab bar: the page behind stays still and gives way to a plain screen with
 * only the icon of the tab under the finger, centred; that page opens on release and the icon fades.
 */
test.describe('sliding along the tab bar', () => {
  test.use({ viewport: { width: 393, height: 851 }, isMobile: false, hasTouch: false });
  test('keeps the page still, shows the tab under the finger, opens it on release', async ({ page }) => {
    await signIn(page, SEED.salon);
    await expect(page.getByTestId('pulse')).toBeVisible();
    const track = page.locator('.pager-track');
    const shift = () => track.evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).m41);
    const bar = (await page.getByTestId('tab-bar').boundingBox())!;
    const y = bar.y + bar.height / 2, slot = bar.width / 5;
    await page.mouse.move(bar.x + slot * 0.5, y);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(bar.x + slot * 0.5 + (slot * 3 * i) / 12, y);
    await expect(page.getByTestId('tab-stage')).toContainText('Money');
    expect(await shift()).toBe(0);
    await page.mouse.up();
    await expect(page).toHaveURL(/view=money/);
    await expect(page.getByTestId('tab-stage')).toHaveCount(0);
  });
});
