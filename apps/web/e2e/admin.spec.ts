import { test, expect } from '@playwright/test';
import { Client } from 'pg';
import { codeAt, stepAt } from '../../api/src/admin/totp';
import type { Page } from '@playwright/test';
import { signIn, TEST_PASSWORD } from './helpers';

/** Opens a section of the console; on a phone the ones not in the tab bar sit under More. */
async function openSection(page: Page, name: string) {
  if ((page.viewportSize()?.width ?? 0) < 1024) await page.locator('.la-tab', { hasText: 'More' }).click();
  await page.locator('button.la-item:visible', { hasText: name }).first().click();
}

/** The admin console's own sign-in (apart from the business app): email + password. */
async function consoleSignIn(page: Page, email: string) {
  await page.goto('/admin');
  await page.getByTestId('admin-email').fill(email);
  await page.getByTestId('admin-password').fill(TEST_PASSWORD);
  await page.getByTestId('admin-signin').click();
}

/**
 * The admin console: its own sign-in page (email + password), the authenticator set up once
 * (QR + key), then the overview. Reloading keeps the session; this computer is remembered,
 * so signing in again needs only the password.
 */
test('a new admin signs in to the console, sets up the authenticator once, and the computer is remembered', async ({ page }) => {
  const email = `admin${Date.now().toString(36)}@example.com`;
  await signIn(page, email);
  const db = new Client({ connectionString: process.env.DATABASE_MIGRATION_URL ?? 'postgres://orbit_admin:orbit_admin_dev@localhost:5432/orbit' });
  await db.connect();
  await db.query(`UPDATE users SET is_platform_admin = true WHERE email = $1`, [email]);
  await db.query(`INSERT INTO admin_users (user_id, role) SELECT id, 'owner' FROM users WHERE email = $1`, [email]);
  await db.end();
  // The console does not use the business app's sign-in.
  await page.evaluate(() => localStorage.clear());

  await consoleSignIn(page, email);
  const gate = page.getByTestId('admin-gate');
  await expect(gate).toContainText('scan this with an authenticator app');
  await expect(gate.locator('svg')).toBeVisible();
  const key = (await gate.locator('.mono').first().innerText()).replace(/\s+/g, '');
  await page.getByTestId('admin-code').fill('000000');
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(gate).toContainText('not right');
  await page.getByTestId('admin-code').fill(codeAt(key, stepAt()));
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.getByTestId('admin-insight')).toBeVisible();
  await openSection(page, 'Overview');
  await expect(page.getByTestId('admin-overview')).toContainText('monthly recurring revenue');

  // Sections work and the session survives a reload (this tab only).
  await openSection(page, 'Messaging');
  await expect(page.getByText('Automatic messages')).toBeVisible();
  await expect(page.getByText('Renewal reminder (7 days before)')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('admin-gate')).toHaveCount(0);
  await openSection(page, 'Team');
  await expect(page.getByText(email)).toBeVisible();

  // Businesses: health with its reasons, and an action from the sheet lands with a notice.
  await page.locator('.la-tab', { hasText: 'Businesses' }).click();
  await page.locator('.la-brow').first().click();
  const detail = page.getByTestId('business-detail');
  await expect(detail).toContainText('Why');
  await detail.locator('.la-tile', { hasText: 'Note' }).click();
  await detail.getByPlaceholder('What happened, what you agreed').fill('Called the owner about WhatsApp');
  await detail.getByRole('button', { name: 'Add note' }).click();
  await expect(page.getByText('Note added')).toBeVisible();
  await page.locator('.la-detail-close').click();

  // Sign out, sign back in: this computer is remembered, so no code.
  if ((page.viewportSize()?.width ?? 0) < 1024) await page.locator('.la-tab', { hasText: 'More' }).click();
  await page.getByTestId('admin-signout').locator('visible=true').click();
  await expect(page.getByTestId('admin-gate')).toBeVisible();
  await consoleSignIn(page, email);
  await expect(page.getByTestId('admin-insight')).toBeVisible();
  await expect(page.getByTestId('admin-code')).toHaveCount(0);
});

/**
 * Try a plan: an admin opens the team's sandbox salon on any plan and uses it as the owner.
 * Free first, then up to Pro (the upgrade moment and Pro Today), then Enterprise white-label.
 */
test('an admin tries every plan on the preview salon, never touching a customer', async ({ page }) => {
  const email = `admin${Date.now().toString(36)}p@example.com`;
  await signIn(page, email);
  const db = new Client({ connectionString: process.env.DATABASE_MIGRATION_URL ?? 'postgres://orbit_admin:orbit_admin_dev@localhost:5432/orbit' });
  await db.connect();
  await db.query(`UPDATE users SET is_platform_admin = true WHERE email = $1`, [email]);
  await db.query(`INSERT INTO admin_users (user_id, role) SELECT id, 'support' FROM users WHERE email = $1`, [email]);
  const before = (await db.query(`SELECT p.code FROM businesses b JOIN plans p ON p.id = b.plan_id WHERE b.slug = 'glow-studio'`)).rows[0]?.code;

  await consoleSignIn(page, email);
  const gate = page.getByTestId('admin-gate');
  await expect(gate.locator('svg')).toBeVisible();
  const key = (await gate.locator('.mono').first().innerText()).replace(/\s+/g, '');
  await page.getByTestId('admin-code').fill(codeAt(key, stepAt()));
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await openSection(page, 'Try a plan');

  // Reset so the run starts from a known sandbox on Free.
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Reset sample data' }).click();
  await page.waitForURL(/\/bridge/);
  await expect(page.getByTestId('pulse')).toBeVisible();
  await expect(page.getByText('Plan Preview Salon').locator('visible=true').first()).toBeVisible();
  await page.getByRole('button', { name: /stop viewing|exit/i }).click();
  await page.waitForURL(/\/admin/);

  // Up to Pro: the customer's upgrade moment, then Pro Today.
  await openSection(page, 'Try a plan');
  await page.getByTestId('preview-pro').click();
  await page.waitForURL(/\/bridge/);
  await expect(page.getByTestId('upgrade-celebration')).toBeVisible();
  await page.getByTestId('upgrade-continue').click();
  await expect(page.getByTestId('pro-hero')).toContainText('Orbit Pro');
  await page.getByRole('button', { name: /stop viewing|exit/i }).click();
  await page.waitForURL(/\/admin/);

  // Enterprise is white-label.
  await openSection(page, 'Try a plan');
  await page.getByTestId('preview-enterprise').click();
  await page.waitForURL(/\/bridge/);
  await expect(page.locator('main.space-theme')).toHaveAttribute('data-whitelabel', 'true');

  // The real customer's plan never changed; the sandbox is the one that moved.
  const after = (await db.query(`SELECT p.code FROM businesses b JOIN plans p ON p.id = b.plan_id WHERE b.slug = 'glow-studio'`)).rows[0]?.code;
  const sandbox = (await db.query(`SELECT p.code FROM businesses b JOIN plans p ON p.id = b.plan_id WHERE b.slug = 'orbit-plan-preview'`)).rows[0]?.code;
  await db.end();
  expect(after).toBe(before);
  expect(sandbox).toBe('enterprise');
});

/**
 * On a computer, Try a plan shows the sample salon on a phone, a laptop and a desktop side by
 * side, each laid out as that screen really would be; plans switch without leaving the screen.
 */
test.describe('on a computer', () => {
  test.use({ viewport: { width: 1600, height: 1000 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 });
  test('an admin sees a plan on phone, laptop and desktop at once, and switches plans there', async ({ page }) => {
    const email = `admin${Date.now().toString(36)}d@example.com`;
    await signIn(page, email);
    const db = new Client({ connectionString: process.env.DATABASE_MIGRATION_URL ?? 'postgres://orbit_admin:orbit_admin_dev@localhost:5432/orbit' });
    await db.connect();
    await db.query(`UPDATE users SET is_platform_admin = true WHERE email = $1`, [email]);
    await db.query(`INSERT INTO admin_users (user_id, role) SELECT id, 'support' FROM users WHERE email = $1`, [email]);
    await db.end();
    await page.evaluate(() => localStorage.clear());

    await consoleSignIn(page, email);
    const gate = page.getByTestId('admin-gate');
    await expect(gate.locator('svg')).toBeVisible();
    const key = (await gate.locator('.mono').first().innerText()).replace(/\s+/g, '');
    await page.getByTestId('admin-code').fill(codeAt(key, stepAt()));
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await openSection(page, 'Try a plan');
    await page.getByTestId('preview-pro').click();
    await page.waitForURL(/\/admin\/preview\?plan=pro/);

    const preview = page.getByTestId('device-preview');
    await expect(preview).toBeVisible();
    for (const d of ['phone', 'laptop', 'desktop']) await expect(page.getByTestId(`dp-frame-${d}`)).toBeVisible();
    // Each frame is the real app, laid out for its own size: the phone gets the dock, the desktop does not.
    const phone = page.frameLocator('[data-testid="dp-frame-phone"]');
    const desktop = page.frameLocator('[data-testid="dp-frame-desktop"]');
    await expect(desktop.getByText('Plan Preview Salon').locator('visible=true').first()).toBeVisible({ timeout: 30_000 });
    await expect(phone.getByTestId('pro-hero')).toBeVisible({ timeout: 30_000 });
    await expect(phone.getByTestId('ask-orbit')).toBeVisible();
    // The console has its own Exit: no "viewing as owner" banner inside the frames.
    await expect(phone.getByText('Stop viewing')).toHaveCount(0);
    await expect(desktop.getByTestId('ask-orbit')).toBeHidden();
    await page.waitForTimeout(1500);
    await page.screenshot({ path: process.env.SHOT_DIR ? `${process.env.SHOT_DIR}/dp-all-pro.png` : undefined });

    // One screen at a time, then another plan without leaving.
    await page.getByTestId('dp-view-laptop').click();
    await expect(page.getByTestId('dp-frame-phone')).toHaveCount(0);
    await page.getByTestId('dp-plan-enterprise').click();
    const laptop = page.frameLocator('[data-testid="dp-frame-laptop"]');
    await expect(laptop.getByText('Plan Preview Salon').locator('visible=true').first()).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: process.env.SHOT_DIR ? `${process.env.SHOT_DIR}/dp-laptop-enterprise.png` : undefined });

    // Exit goes back to the console, signed in as the admin again.
    await page.getByTestId('dp-exit').click();
    await page.waitForURL(/\/admin\?tab=preview/);
    await expect(page.getByTestId('plan-preview')).toBeVisible();
  });
});
