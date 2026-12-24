import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { SEED, signIn } from './helpers';

/**
 * One-click WhatsApp on a phone: Orbit sends the owner to Meta's sign-in page (not a pop-up,
 * which never comes back on phones) and Meta brings them back to /connect/meta.
 * Needs the API started with META_APP_ID, META_APP_SECRET, META_VERIFY_TOKEN and
 * META_WA_CONFIG_ID set (run with E2E_META_ONECLICK=1). Meta itself is stood in for here.
 */
const ADMIN_DB = process.env.DATABASE_ADMIN_URL ?? 'postgres://orbit_admin:orbit_admin_dev@localhost:5432/orbit';
const psql = (sql: string) => execFileSync('psql', [ADMIN_DB, '-v', 'ON_ERROR_STOP=1', '-tAc', sql], { encoding: 'utf8' }).trim();

test.describe('One-click WhatsApp on a phone', () => {
  test.skip(!process.env.E2E_META_ONECLICK, 'API not started with the Meta one-click settings');
  test.beforeAll(() => {
    psql(`UPDATE businesses SET plan_id = (SELECT id FROM plans WHERE code = 'pro') WHERE slug = 'glow-studio'`);
    // The upgrade celebration is not what this test is about.
    psql(`UPDATE plan_changes SET seen_at = now() WHERE business_id = (SELECT id FROM businesses WHERE slug = 'glow-studio')`);
  });
  test.afterAll(() => psql(`UPDATE businesses SET plan_id = (SELECT id FROM plans WHERE code = 'plus') WHERE slug = 'glow-studio'`));

  const connectWhatsApp = async (page: import('@playwright/test').Page) => {
    await page.goto('/bridge?view=powers');
    await page.locator('[data-power="whatsapp"]').getByRole('button', { name: /Connect/ }).click();
  };

  test('goes to Meta\'s sign-in page and comes back to Orbit', async ({ page }) => {
    let dialog: URL | null = null;
    // Meta's sign-in page: the owner finishes there and Meta sends them back with a code.
    await page.route('https://www.facebook.com/**', async (route) => {
      dialog = new URL(route.request().url());
      const back = new URL(dialog.searchParams.get('redirect_uri')!);
      back.searchParams.set('code', 'code-from-meta-123');
      back.searchParams.set('state', dialog.searchParams.get('state')!);
      await route.fulfill({ status: 302, headers: { location: back.toString() } });
    });
    await signIn(page, SEED.salon);
    await connectWhatsApp(page);
    await page.waitForURL(/\/connect\/meta/);
    expect(dialog!.pathname).toMatch(/\/dialog\/oauth$/);
    expect(dialog!.searchParams.get('config_id')).toBeTruthy();
    expect(dialog!.searchParams.get('response_type')).toBe('code');
    expect(dialog!.searchParams.get('redirect_uri')).toBe(`${new URL(page.url()).origin}/connect/meta`);
    expect(JSON.parse(dialog!.searchParams.get('extras')!)).toMatchObject({ setup: {} });
    // Back in Orbit, the code goes to Orbit's server. (Meta is not reachable from this test, so
    // the swap fails here; the owner sees why and a way back.)
    await expect(page.getByTestId('meta-return').getByRole('alert')).toContainText('Meta');
    await page.getByRole('button', { name: 'Back to Powers' }).click();
    await page.waitForURL(/view=powers/);
  });

  test('cancelled on Meta\'s page: back on Powers, nothing changed', async ({ page }) => {
    await page.route('https://www.facebook.com/**', async (route) => {
      const d = new URL(route.request().url());
      const back = new URL(d.searchParams.get('redirect_uri')!);
      back.searchParams.set('error', 'access_denied');
      back.searchParams.set('state', d.searchParams.get('state')!);
      await route.fulfill({ status: 302, headers: { location: back.toString() } });
    });
    await signIn(page, SEED.salon);
    await connectWhatsApp(page);
    await page.waitForURL(/view=powers.*result=declined/);
    await expect(page.getByText('Connection was cancelled. Nothing was changed.')).toBeVisible();
  });

  test('a return that this browser did not start is ignored', async ({ page }) => {
    await signIn(page, SEED.salon);
    await page.goto('/connect/meta?code=forged-code-123&state=whatsapp.forged');
    await page.waitForURL(/view=powers.*result=expired/);
  });
});
