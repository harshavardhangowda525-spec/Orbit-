import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { SEED, signIn } from './helpers';

const DB = process.env.DATABASE_MIGRATION_URL ?? 'postgres://orbit_migrator:orbit_migrator_dev@localhost:5432/orbit';
const ADMIN_DB = process.env.DATABASE_ADMIN_URL ?? 'postgres://orbit_admin:orbit_admin_dev@localhost:5432/orbit';

function psql(sql: string, url = ADMIN_DB) {
  return execFileSync('psql', [url, '-v', 'ON_ERROR_STOP=1', '-tAc', sql], { encoding: 'utf8' }).trim();
}

function setGlowPlan(code: string) {
  psql(
    `UPDATE businesses SET plan_id = (SELECT id FROM plans WHERE code = '${code}') WHERE slug = 'glow-studio';`,
  );
}

test.describe('Phase 6: premium experience by plan', () => {
  test.beforeAll(() => {
    // Ensure a clean starting state on Free for Glow Studio
    psql(`DELETE FROM plan_changes WHERE business_id = (SELECT id FROM businesses WHERE slug = 'glow-studio');`);
    psql(`DELETE FROM milestones WHERE business_id = (SELECT id FROM businesses WHERE slug = 'glow-studio');`);
    psql(`UPDATE business_profiles SET appearance = '{"theme":"space","brandColor":null,"avatarStyle":"initials","festivals":["diwali","christmas"]}' WHERE business_id = (SELECT id FROM businesses WHERE slug = 'glow-studio');`);
    setGlowPlan('free');
    psql(`DELETE FROM plan_changes WHERE business_id = (SELECT id FROM businesses WHERE slug = 'glow-studio');`);
  });

  test.afterAll(() => {
    // Restore Glow Studio to its seeded Plus/Space state so other specs stay unaffected
    psql(`DELETE FROM plan_changes WHERE business_id = (SELECT id FROM businesses WHERE slug = 'glow-studio');`);
    psql(`DELETE FROM milestones WHERE business_id = (SELECT id FROM businesses WHERE slug = 'glow-studio');`);
    psql(`UPDATE business_profiles SET appearance = '{"theme":"space","brandColor":null,"avatarStyle":"initials","festivals":["diwali","christmas"]}' WHERE business_id = (SELECT id FROM businesses WHERE slug = 'glow-studio');`);
    setGlowPlan('plus');
    psql(`DELETE FROM plan_changes WHERE business_id = (SELECT id FROM businesses WHERE slug = 'glow-studio');`);
  });

  test('three looks in Appearance on Free: Orbit, Liquid, Dark, no locks, no retired looks', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, SEED.salon);
    await page.goto('/bridge?view=look');
    await expect(page.getByTestId('appearance-panel')).toBeVisible();
    const looks = page.getByTestId('appearance-panel').getByRole('radio');
    await expect(looks).toHaveText(['Orbit', 'Liquid', 'Dark']);
    for (const old of ['midnight', 'sunrise', 'forest', 'festive', 'brand']) await expect(page.getByTestId(`theme-${old}`)).toHaveCount(0);

    // Free can switch to Orbit (light), saved for the business
    await page.getByTestId('theme-light').click();
    await expect(page.locator('main.space-theme')).toHaveAttribute('data-theme', 'light');
    await expect(page.locator('main.space-theme')).toHaveClass(/sky-flat/);
    await expect.poll(() => psql(`SELECT appearance->>'theme' FROM business_profiles WHERE business_id = (SELECT id FROM businesses WHERE slug = 'glow-studio')`)).toBe('light');

    // Back to Dark
    await page.getByTestId('theme-space').click();
    await expect(page.locator('main.space-theme')).toHaveAttribute('data-theme', 'space');
    await expect(page.locator('main.space-theme')).toHaveClass(/sky-dark/);
  });

  test('look button beside the photo: pick a look on a phone, it sticks after reload; a retired look shows as Dark', async ({ page }) => {
    // An owner who had picked Midnight before it was retired
    psql(`UPDATE business_profiles SET appearance = jsonb_set(appearance, '{theme}', '"midnight"') WHERE business_id = (SELECT id FROM businesses WHERE slug = 'glow-studio');`);
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, SEED.salon);
    await page.goto('/bridge');
    const main = page.locator('main.space-theme');
    await expect(main).toHaveAttribute('data-theme', 'space');
    const btn = page.getByTestId('look-button').first();
    await expect(btn).toBeVisible();
    await expect(btn).toHaveAttribute('aria-label', 'Change look, now Dark');

    // It sits right beside the photo
    const pair = page.locator('.me-pair').first();
    await expect(pair.getByTestId('me-button')).toBeVisible();

    // Open: three looks, the current one ticked; Escape closes
    await btn.click();
    const pop = page.getByTestId('look-pop');
    await expect(pop.getByRole('radio')).toHaveText(['Orbit', 'Liquid', 'Dark']);
    await expect(pop.getByTestId('look-space')).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await expect(pop).toHaveCount(0);

    // Pick Liquid: the app changes at once and the choice is saved
    await btn.click();
    await page.getByTestId('look-liquid').click();
    await expect(pop).toHaveCount(0);
    await expect(main).toHaveAttribute('data-theme', 'liquid');
    await expect(main).toHaveClass(/sky-liquid/);
    await expect.poll(() => psql(`SELECT appearance->>'theme' FROM business_profiles WHERE business_id = (SELECT id FROM businesses WHERE slug = 'glow-studio')`)).toBe('liquid');

    // Pick Orbit, then reload: still Orbit
    await page.getByTestId('look-button').first().click();
    await page.getByTestId('look-light').click();
    await expect(main).toHaveAttribute('data-theme', 'light');
    await expect.poll(() => psql(`SELECT appearance->>'theme' FROM business_profiles WHERE business_id = (SELECT id FROM businesses WHERE slug = 'glow-studio')`)).toBe('light');
    await page.reload();
    await expect(page.locator('main.space-theme')).toHaveAttribute('data-theme', 'light');
    await expect(page.getByTestId('look-button').first()).toHaveAttribute('aria-label', 'Change look, now Orbit');

    // A failed save puts the old look back
    await page.route('**/experience/appearance', (r) => r.fulfill({ status: 500, body: '{}' }));
    await page.getByTestId('look-button').first().click();
    await page.getByTestId('look-space').click();
    await expect(page.locator('main.space-theme')).toHaveAttribute('data-theme', 'light');
    await page.unroute('**/experience/appearance');

    // Also beside the photo on the Inbox tab
    await page.goto('/bridge?view=inbox');
    await expect(page.locator('.me-pair').getByTestId('look-button').first()).toBeVisible();
    psql(`UPDATE business_profiles SET appearance = jsonb_set(appearance, '{theme}', '"space"') WHERE business_id = (SELECT id FROM businesses WHERE slug = 'glow-studio');`);
  });

  test('upgrade celebration once, Pro visuals & Morning Story, then calm downgrade', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, SEED.salon);

    // Upgrade Free -> Pro (trigger inserts plan_changes row)
    setGlowPlan('pro');
    await page.goto('/bridge');

    // Celebration modal appears once
    await expect(page.getByTestId('upgrade-celebration')).toBeVisible();
    await page.getByTestId('upgrade-continue').click();
    await expect(page.getByTestId('upgrade-celebration')).toBeHidden();

    // Pro shine badge, trails, Wins card, Morning Story, and What's new checklist
    await expect(page.getByTestId('pro-hero')).toContainText('Orbit Pro');
    await expect(page.getByTestId('orbit-system')).toHaveAttribute('data-trails', 'true');
    await expect(page.getByTestId('whats-new-card')).toBeVisible();
    await expect(page.getByTestId('pro-week-money')).toBeVisible();
    await expect(page.getByTestId('wins-today')).toBeVisible();
    await expect(page.getByTestId('milestone-rings')).toBeVisible();
    await expect(page.getByTestId('morning-story-card')).toBeVisible();

    // Open Morning Story and step through all 4 cards
    await page.getByTestId('open-morning-story').click();
    await expect(page.getByTestId('story-slide-0')).toBeVisible();
    await page.getByTestId('story-next').click();
    await expect(page.getByTestId('story-slide-1')).toBeVisible();
    await page.getByTestId('story-next').click();
    await expect(page.getByTestId('story-slide-2')).toBeVisible();
    await page.getByTestId('story-next').click();
    await expect(page.getByTestId('story-slide-3')).toBeVisible();
    await page.getByTestId('story-next').click();
    await expect(page.getByTestId('morning-story-modal')).toBeHidden();

    // Reload: celebration must NOT reappear
    await page.reload();
    await expect(page.getByTestId('pulse')).toBeVisible();
    await expect(page.getByTestId('upgrade-celebration')).toHaveCount(0);

    // Switch to Dark on Pro
    await page.goto('/bridge?view=look');
    await page.getByTestId('theme-space').click();
    await expect(page.locator('main.space-theme')).toHaveAttribute('data-theme', 'space');

    // Downgrade Pro -> Free: calm summary appears, and the look stays (every plan has all three)
    setGlowPlan('free');
    await page.goto('/bridge');
    await expect(page.getByTestId('downgrade-summary')).toBeVisible();
    await expect(page.locator('main.space-theme')).toHaveAttribute('data-theme', 'space');
    await page.getByTestId('downgrade-dismiss').click();
    await expect(page.getByTestId('downgrade-summary')).toBeHidden();
  });

  test('Business visuals (constellation ring, brand colour, report, phone + desktop no overflow) & Enterprise white-label', async ({ page }) => {
    // Seed 2 branches + Success Manager setting for Business
    psql(
      `INSERT INTO locations (business_id, name) SELECT id, 'Indiranagar' FROM businesses WHERE slug = 'glow-studio' AND NOT EXISTS (SELECT 1 FROM locations WHERE business_id = businesses.id AND name = 'Indiranagar');
       INSERT INTO locations (business_id, name) SELECT id, 'Koramangala' FROM businesses WHERE slug = 'glow-studio' AND NOT EXISTS (SELECT 1 FROM locations WHERE business_id = businesses.id AND name = 'Koramangala');`,
    );
    psql(
      `INSERT INTO platform_settings (key, value) VALUES ('support.success_manager', '{"name":"Ananya Rao","role":"Success Manager","phone":"+919876543210","whatsapp":"919876543210"}')
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;`,
    );
    setGlowPlan('business');
    psql(`UPDATE plan_changes SET seen_at = now() WHERE business_id = (SELECT id FROM businesses WHERE slug = 'glow-studio');`);

    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, SEED.salon);
    await page.goto('/bridge');
    await expect(page.getByTestId('pro-hero')).toContainText('Orbit Business');
    await expect(page.getByTestId('constellation-ring').getByTestId('branch-dot').first()).toBeVisible();
    await expect(page.getByTestId('success-manager-card')).toContainText('Ananya Rao');

    // Open Monthly Business Report
    await page.getByTestId('open-business-report').click();
    await expect(page.getByTestId('business-report-modal')).toBeVisible();
    await page.getByTestId('business-report-modal').getByRole('button', { name: 'Close' }).click();

    // Check phone (390×844) has no horizontal scroll
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/bridge');
    await expect(page.getByTestId('pulse')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(overflow).toBe(false);

    // Switch to Enterprise white-label: NO "Orbit" branding on Bridge or public page
    setGlowPlan('enterprise');
    psql(`UPDATE plan_changes SET seen_at = now() WHERE business_id = (SELECT id FROM businesses WHERE slug = 'glow-studio');`);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/bridge');
    await expect(page.locator('main.space-theme')).toHaveAttribute('data-whitelabel', 'true');
    await expect(page.getByTestId('plan-badge')).toHaveCount(0);
    await expect(page.getByTestId('app-nav')).not.toContainText('Orbit');

    await page.goto('/glow-studio');
    await expect(page.locator('main')).not.toContainText('Powered by Orbit');
  });
});
