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

/** Instagram's own login. Needs the API started with INSTAGRAM_APP_ID and INSTAGRAM_APP_SECRET too (E2E_IG_LOGIN=1). */
test.describe('Instagram without Facebook', () => {
  test.skip(!process.env.E2E_IG_LOGIN, 'API not started with the Instagram login settings');
  test.beforeAll(() => {
    psql(`UPDATE businesses SET plan_id = (SELECT id FROM plans WHERE code = 'pro') WHERE slug = 'glow-studio'`);
    psql(`UPDATE plan_changes SET seen_at = now() WHERE business_id = (SELECT id FROM businesses WHERE slug = 'glow-studio')`);
  });
  test.afterAll(() => psql(`UPDATE businesses SET plan_id = (SELECT id FROM plans WHERE code = 'plus') WHERE slug = 'glow-studio'`));

  test('Connect opens Instagram, never Facebook, and comes back to Orbit', async ({ page }) => {
    let asked: URL | null = null;
    let facebook = 0;
    let sent: any = null;
    await page.route(/facebook\.com|facebook\.net/, (r) => { if (r.request().isNavigationRequest()) facebook++; return r.abort(); });
    await page.route('https://www.instagram.com/**', async (route) => {
      asked = new URL(route.request().url());
      const back = `${asked.searchParams.get('redirect_uri')}?code=code-from-instagram&state=${asked.searchParams.get('state')}#_`;
      await route.fulfill({ status: 302, headers: { location: back } });
    });
    await page.route('**/channels/instagram/login', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      sent = route.request().postDataJSON();
      await route.fulfill({ status: 201, contentType: 'application/json', headers: { 'access-control-allow-origin': new URL(page.url()).origin, 'access-control-allow-credentials': 'true' }, body: '{"ok":true}' });
    });
    await signIn(page, SEED.salon);
    await page.goto('/bridge?view=powers');
    await page.locator('[data-power="instagram"]').getByRole('button', { name: /Connect/ }).click();
    await page.waitForURL(/view=powers.*result=connected.*power=instagram/);
    const origin = new URL(page.url()).origin;
    expect(asked!.pathname).toBe('/oauth/authorize');
    expect(asked!.searchParams.get('scope')).toContain('instagram_business_manage_messages');
    expect(asked!.searchParams.get('enable_fb_login')).toBe('false');
    expect(sent).toEqual({ code: 'code-from-instagram', redirectUri: `${origin}/connect/meta` });
    expect(facebook).toBe(0);
  });

  test('by hand: only the token is needed', async ({ page }) => {
    await signIn(page, SEED.salon);
    await page.goto('/bridge?view=powers');
    await page.locator('[data-by-hand="instagram"]').click();
    const form = page.getByTestId('connect-instagram');
    await expect(form.locator('input[required]')).toHaveCount(1);
    await expect(form.locator('input').first()).toHaveAttribute('type', 'password');
    await form.screenshot({ path: 'test-results/ig-form.png' });
  });
});

/** Meta's Unified login. Needs the API started with META_APP_ID, META_APP_SECRET and META_IG_CONFIG_ID (E2E_IG_UNIFIED=1). */
test.describe('Instagram through Unified login', () => {
  test.skip(!process.env.E2E_IG_UNIFIED, 'API not started with META_IG_CONFIG_ID');
  test.beforeAll(() => {
    psql(`UPDATE businesses SET plan_id = (SELECT id FROM plans WHERE code = 'pro') WHERE slug = 'glow-studio'`);
    psql(`UPDATE plan_changes SET seen_at = now() WHERE business_id = (SELECT id FROM businesses WHERE slug = 'glow-studio')`);
  });
  test.afterAll(() => psql(`UPDATE businesses SET plan_id = (SELECT id FROM plans WHERE code = 'plus') WHERE slug = 'glow-studio'`));

  const run = async (page: import('@playwright/test').Page, answer: object) => {
    const seen: { asked?: URL; sent?: any } = {};
    await page.route('https://www.facebook.com/**', async (route) => {
      seen.asked = new URL(route.request().url());
      await route.fulfill({ status: 302, headers: { location: `${seen.asked.searchParams.get('redirect_uri')}?code=code-from-meta-9&state=${seen.asked.searchParams.get('state')}` } });
    });
    await page.route('**/channels/instagram/unified', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      seen.sent = route.request().postDataJSON();
      await route.fulfill({ status: 201, contentType: 'application/json', headers: { 'access-control-allow-origin': new URL(page.url()).origin, 'access-control-allow-credentials': 'true' }, body: JSON.stringify(answer) });
    });
    await signIn(page, SEED.salon);
    await page.goto('/bridge?view=powers');
    await page.locator('[data-power="instagram"]').getByRole('button', { name: /Connect/ }).click();
    return seen;
  };

  test('one tap, one account: connected', async ({ page }) => {
    const seen = await run(page, { ok: true, account: '@orbit_shop' });
    await page.waitForURL(/view=powers.*result=connected.*power=instagram/);
    expect(seen.asked!.pathname).toMatch(/\/dialog\/oauth$/);
    expect(seen.asked!.searchParams.get('config_id')).toBeTruthy();
    expect(seen.asked!.searchParams.get('prompt')).toBe('login');
    expect(seen.sent).toEqual({ code: 'code-from-meta-9', redirectUri: `${new URL(page.url()).origin}/connect/meta` });
  });

  test('several accounts: pick one, with nothing about Pages', async ({ page }) => {
    await run(page, { selection: 'x'.repeat(40), only: 'instagram', pages: [{ id: '17840000000000055', name: '@orbit_shop', instagram: { id: '17840000000000055', username: null } }, { id: '17840000000000066', name: '@orbit_two', instagram: { id: '17840000000000066', username: null } }] });
    const pick = page.getByTestId('page-picker');
    await expect(pick).toContainText('Which Instagram account?');
    await expect(pick.locator('input[type=checkbox]')).toHaveCount(0);
    await pick.getByText('@orbit_two').click();
    await expect(pick.getByRole('button', { name: 'Connect' })).toBeEnabled();
    await pick.screenshot({ path: 'test-results/ig-pick.png' });
  });
});
