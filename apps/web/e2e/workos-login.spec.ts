import { expect, test } from '@playwright/test';
import { createHash } from 'node:crypto';
import { FakeWorkos } from '../../api/test/workos-fake';

/**
 * Hosted sign-in end to end: the real login page and API, with a stand-in for WorkOS.
 * Needs the API started with AUTH_PROVIDER=workos WORKOS_API_URL=http://127.0.0.1:4010
 * WORKOS_API_KEY=sk_test_fake WORKOS_CLIENT_ID=client_fake, and E2E_WORKOS=1 here.
 */
test.skip(!process.env.E2E_WORKOS, 'needs the API running with the WorkOS stand-in');
const wos = new FakeWorkos();
const GOOD = 'mango-train-river-42';
const email = (n: string) => `${n}-${Date.now()}@example.com`;
const inside = /\/(agree|onboarding|setup|welcome)/;
test.beforeAll(() => wos.start(4010));
test.afterAll(() => wos.stop());

for (const name of ['google', 'microsoft', 'apple'] as const) {
  test(`Continue with ${name}: there and back, signed in, nothing left in the address`, async ({ page }) => {
    wos.next = { email: email(name), first: 'Asha', verified: true };
    await page.goto('/login');
    const asked = page.waitForRequest((r) => r.url().includes('/user_management/authorize'));
    await page.getByTestId(`social-${name}`).click();
    expect(new URL((await asked).url()).searchParams.get('provider')).toBe({ google: 'GoogleOAuth', microsoft: 'MicrosoftOAuth', apple: 'AppleOAuth' }[name]);
    await expect(page).toHaveURL(inside, { timeout: 20_000 });
    expect(page.url()).not.toContain('code=');
    expect(await page.evaluate(() => [!!localStorage.getItem('orbit.token'), localStorage.getItem('orbit.social')])).toEqual([true, null]);
  });
}

test('sign up with a password, wrong code, new code, then in', async ({ page }) => {
  const me = email('new');
  await page.goto('/login?mode=signup');
  await page.locator('input[type=email]').fill(me);
  await page.locator('input[autocomplete="new-password"]').fill(GOOD);
  await page.locator('form button[type=submit]').click();
  await expect(page.getByText(me)).toBeVisible();
  await page.getByTestId('email-code').fill('000000');
  await expect(page.locator('[role=alert]').filter({ hasText: /code/i })).toBeVisible();
  const first = wos.lastCode(me);
  await page.getByRole('button', { name: 'Send a new code' }).click();
  await expect(page.getByText('We sent a new code.')).toBeVisible();
  expect(wos.lastCode(me)).not.toBe(first);
  await page.getByTestId('email-code').fill(wos.lastCode(me)!);
  await expect(page).toHaveURL(inside, { timeout: 20_000 });
});

test('forgot password: link, a weak one refused, new password, in', async ({ page }) => {
  const me = email('forgot');
  wos.add(me, 'old-river-stone-9', true);
  await page.goto('/login');
  await page.locator('input[type=email]').fill(me);
  await page.getByRole('button', { name: /forgot/i }).click();
  await page.locator('form button[type=submit]').click();
  await expect.poll(() => wos.lastToken(me)).toBeTruthy();
  await page.goto(`/login?token=${wos.lastToken(me)}`);
  await expect(page).toHaveURL(/\/login$/);
  await page.locator('input[autocomplete="new-password"]').fill('password123');
  await page.locator('form button[type=submit]').click();
  await expect(page.getByText(/too easy to guess/)).toBeVisible();
  await page.locator('input[autocomplete="new-password"]').fill(GOOD);
  await page.locator('form button[type=submit]').click();
  await expect(page).toHaveURL(inside, { timeout: 20_000 });
});

test('a sign-in link made by someone else does not work here', async ({ page }) => {
  const verifier = 'x'.repeat(43);
  const code = wos.allow(email('attacker'), createHash('sha256').update(verifier).digest('base64url'));
  await page.goto(`/login?code=${code}&state=made-by-someone-else`);
  await expect(page.getByText(/didn't finish/)).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('orbit.token'))).toBeNull();
  expect(wos.calls.some((c) => c.body.code === code)).toBe(false);
});

test('cancelling at Google comes back with a plain note', async ({ page }) => {
  await page.goto('/login?error=access_denied&error_description=x');
  await expect(page.getByText(/You cancelled that sign-in/)).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});
