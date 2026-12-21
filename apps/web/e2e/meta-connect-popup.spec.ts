import { test, expect, devices } from '@playwright/test';
import { signIn, SEED } from './helpers';

/**
 * One-click WhatsApp: Meta's window must open straight from the tap (phone browsers block
 * a window that opens after waiting for a download), and a window that closes without
 * finishing must say so instead of failing silently.
 *
 * Facebook's script is replaced by a stand-in that records whether the tap was still
 * "live" when Meta's window was asked for, then closes without a code.
 * On a computer: phones and the installed app go to Meta's sign-in page instead (meta-connect.spec.ts).
 */
test.use({ ...devices['Desktop Chrome'] });
test('connecting WhatsApp opens Meta from the tap and explains a closed window', async ({ page }) => {
  await page.route('https://connect.facebook.net/**', (r) =>
    r.fulfill({
      contentType: 'application/javascript',
      body: `window.FB = {
        init: function () {},
        login: function (cb, opts) {
          window.__metaLogin = { active: navigator.userActivation ? navigator.userActivation.isActive : true, opts: opts };
          setTimeout(function () { cb({ status: 'unknown' }); }, 50);
        }
      };
      setTimeout(function () { window.fbAsyncInit && window.fbAsyncInit(); }, 0);`,
    }),
  );
  // The server's Meta app settings, as a server with one-click WhatsApp set up returns them.
  await page.route('**/channels/meta/setup', (r) =>
    r.fulfill({ json: { oneClick: { whatsapp: true, pages: true }, appId: '1234567890', version: 'v27.0', whatsappConfigId: '111', loginConfigId: '222' } }),
  );
  await page.route('**/powers', async (r) => {
    if (r.request().method() !== 'GET') return r.continue();
    const res = await r.fetch();
    const list = (await res.json()) as any[];
    // Make sure WhatsApp shows a Connect button whatever the seeded plan allows.
    r.fulfill({ response: res, json: list.map((p) => (p.type === 'whatsapp' ? { ...p, available: true, onPlan: true, connection: null } : p)) });
  });

  await signIn(page, SEED.salon);
  await page.goto('/bridge?view=powers');
  const row = page.locator('[data-power="whatsapp"]');
  await expect(row).toBeVisible();
  // Facebook's script loads with the screen, before any tap.
  await page.waitForFunction(() => !!(window as any).FB);

  await row.getByRole('button', { name: 'Connect' }).click();
  await expect(page.getByText("Meta's window closed before WhatsApp was connected")).toBeVisible();
  const login = await page.evaluate(() => (window as any).__metaLogin);
  expect(login.active).toBe(true);
  expect(login.opts.config_id).toBe('111');
  expect(login.opts.extras).toMatchObject({ sessionInfoVersion: '3' });
});
