import { expect, test } from '@playwright/test';

test('the logo is drawn live once when Orbit opens, a tap skips it, and it stays out of the way', async ({ page, browser }) => {
  const film = page.getByTestId('opening');
  await page.goto('/login');
  await expect(film).toHaveClass('on live'); // the 3D picture is up, not only the plain background
  if (process.env.SHOTS) for (const n of [1, 2, 3, 4]) { await page.screenshot({ path: `${process.env.SHOTS}/opening-${n}.png` }); await page.waitForTimeout(450); }
  await expect(film).toBeHidden({ timeout: 6000 });
  await page.getByLabel('Email address').fill('works@now.example');
  await page.reload();
  await expect(film).toBeHidden();

  // The next time the app is opened: a tap goes straight in.
  const again = await (await browser.newContext()).newPage();
  await again.goto(new URL('/', page.url()).href);
  await again.getByTestId('opening').click();
  await expect(again.getByTestId('opening')).toBeHidden({ timeout: 900 });
  await again.context().close();

  // Not on a link into the app, and not for people who asked for less motion.
  const link = await (await browser.newContext()).newPage();
  await link.goto(new URL('/laptop', page.url()).href);
  await expect(link.getByTestId('opening')).toBeHidden();
  await link.context().close();
  const calm = await (await browser.newContext({ reducedMotion: 'reduce' })).newPage();
  await calm.goto(new URL('/login', page.url()).href);
  await expect(calm.getByTestId('opening')).toBeHidden();
  await calm.context().close();

  // No picture, no waiting: the app opens anyway.
  const bad = await (await browser.newContext()).newPage();
  await bad.route('**/opening.js', (r) => r.abort());
  await bad.goto(new URL('/login', page.url()).href);
  await expect(bad.getByTestId('opening')).toBeHidden({ timeout: 2500 });
  await bad.context().close();
});
