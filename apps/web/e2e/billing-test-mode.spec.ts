import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { SEED, signIn } from './helpers';

/**
 * Billing test mode: needs the API started with ORBIT_BILLING_MODE=test
 * (run with E2E_BILLING_TEST_MODE=1). An owner buys Pro on Orbit's test payment
 * screen: a failed test payment changes nothing, a successful one switches the plan
 * and brings the upgrade celebration. Razorpay is never opened.
 */
const ADMIN_DB = process.env.DATABASE_ADMIN_URL ?? 'postgres://orbit_admin:orbit_admin_dev@localhost:5432/orbit';
const psql = (sql: string) => execFileSync('psql', [ADMIN_DB, '-v', 'ON_ERROR_STOP=1', '-tAc', sql], { encoding: 'utf8' }).trim();
const glow = `(SELECT id FROM businesses WHERE slug = 'glow-studio')`;

test.describe('Plan purchase in billing test mode', () => {
  test.skip(!process.env.E2E_BILLING_TEST_MODE, 'API not started with ORBIT_BILLING_MODE=test');

  test.beforeEach(() => {
    psql(`UPDATE businesses SET plan_id = (SELECT id FROM plans WHERE code = 'free') WHERE slug = 'glow-studio'`);
    psql(`DELETE FROM plan_changes WHERE business_id = ${glow}`);
  });
  test.afterAll(() => {
    psql(`UPDATE businesses SET plan_id = (SELECT id FROM plans WHERE code = 'plus') WHERE slug = 'glow-studio'`);
    psql(`DELETE FROM plan_changes WHERE business_id = ${glow}`);
  });

  test('buy Pro with a test payment: fail first, then succeed', async ({ page }) => {
    let razorpay = false;
    page.on('request', (r) => { if (r.url().includes('razorpay.com')) razorpay = true; });
    await signIn(page, SEED.salon);
    await page.goto('/bridge?view=plan');
    const plan = page.getByTestId('plan');
    await expect(plan.getByTestId('billing-test-mode')).toBeVisible();

    const buyPro = async () => {
      // A phone shows one bigger plan at a time.
      await plan.locator('[data-pick="pro"]').click();
      await plan.locator('.plan-card[data-plan="pro"] button').click();
      await page.locator('input[name="billing-period"][value="monthly"]').check();
      await page.locator('.billing-period-dialog button[type="submit"]').click();
      await expect(page.getByTestId('test-checkout')).toBeVisible();
      await expect(page.getByTestId('test-checkout')).toContainText('Pro');
    };

    await buyPro();
    await page.getByTestId('test-fail').click();
    await expect(page.getByTestId('test-checkout')).toBeHidden();
    await expect(plan.getByRole('alert')).toContainText('Your plan has not changed');
    expect(psql(`SELECT p.code FROM businesses b JOIN plans p ON p.id = b.plan_id WHERE b.slug = 'glow-studio'`)).toBe('free');

    await buyPro();
    await page.getByTestId('test-pay').click();
    await expect(plan.getByTestId('plan-ok')).toContainText('Welcome to');
    await expect(plan.locator('.plan-card[data-plan="pro"]')).toHaveClass(/current/);
    expect(psql(`SELECT p.code FROM businesses b JOIN plans p ON p.id = b.plan_id WHERE b.slug = 'glow-studio'`)).toBe('pro');
    expect(psql(`SELECT count(*) FROM subscription_charges WHERE business_id = ${glow} AND provider_payment_id LIKE 'test_pay_%'`)).not.toBe('0');

    await page.goto('/bridge');
    await expect(page.getByTestId('upgrade-celebration')).toBeVisible();
    expect(razorpay).toBe(false);
  });
});
