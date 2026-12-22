import { test, expect } from '@playwright/test';
import { Client } from 'pg';
import { SEED, signIn } from './helpers';

const DB = process.env.DATABASE_MIGRATION_URL ?? 'postgres://orbit_migrator:orbit_migrator_dev@localhost:5432/orbit';

test('Powers: Outlook Calendar connects through Microsoft, Sheets links to the sheet, reviews ask for the branch', async ({ page }) => {
  const connected = (settings: object, error: string | null = null) => ({ id: '00000000-0000-4000-8000-000000000001', status: 'connected', account: 'meera@example.com', error, lastSyncAt: null, settings });
  let picked: any = null;
  await page.route('**/powers', async (r) => {
    if (r.request().method() !== 'GET') return r.continue();
    const res = await r.fetch();
    const list = (await res.json()) as any[];
    const over: Record<string, object> = {
      outlook_calendar: { connection: null },
      google_sheets: { connection: connected({ url: 'https://docs.google.com/spreadsheets/d/abc/edit' }, 'sync_failed') },
      google_business_profile: { connection: connected(picked ? { location: picked.location } : { locations: [{ name: 'accounts/1/locations/11', title: 'Glow · Indiranagar' }, { name: 'accounts/1/locations/22', title: 'Glow · Jayanagar' }] }) },
    };
    await r.fulfill({ response: res, json: list.map((p) => (over[p.type] ? { ...p, available: true, onPlan: true, ...over[p.type] } : p)) });
  });
  await page.route('**/reviews/location', (r) => {
    picked = r.request().postDataJSON();
    return r.fulfill({ status: 201, json: { ok: true } });
  });
  let started = false;
  await page.route('**/channels/outlook-calendar/connect', (r) => {
    started = true;
    return r.fulfill({ status: 201, json: { url: `${new URL(page.url()).origin}/bridge?view=powers&power=google_sheets&result=not_ready` } });
  });

  await signIn(page, SEED.salon);
  await page.goto('/bridge?view=powers');
  const sheets = page.locator('[data-power="google_sheets"]');
  await expect(sheets.getByRole('link', { name: 'Open sheet' })).toHaveAttribute('href', 'https://docs.google.com/spreadsheets/d/abc/edit');
  await expect(sheets.getByText('The last sync did not work. Orbit will try again.')).toBeVisible();

  const profile = page.locator('[data-power="google_business_profile"]');
  await profile.scrollIntoViewIfNeeded();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/powers.png` });
  await profile.getByLabel('Which location is this business?').selectOption({ label: 'Glow · Jayanagar' });
  await expect(profile.getByLabel('Which location is this business?')).toHaveCount(0);
  expect(picked).toEqual({ location: 'accounts/1/locations/22' });

  await page.locator('[data-power="outlook_calendar"]').getByRole('button', { name: 'Connect' }).click();
  await expect(page.getByText('Google has not switched on Google Sheets for Orbit yet. Nothing was connected.')).toBeVisible();
  expect(started).toBe(true);
});

test('A new Google review: the owner edits the suggested reply, and exactly that text is sent for posting', async ({ page }) => {
  const c = new Client({ connectionString: DB });
  await c.connect();
  await c.query('BEGIN');
  const biz = (await c.query(`SELECT id FROM businesses WHERE slug = 'glow-studio'`)).rows[0].id;
  await c.query(`SELECT set_config('app.business_id', $1, true)`, [biz]);
  const review = (await c.query(`INSERT INTO reviews (business_id, platform, author, rating, text, posted_at) VALUES ($1, 'google', 'Nila Rao', 4, 'Lovely cut, small wait.', now()) RETURNING id`, [biz])).rows[0].id;
  await c.query(
    `INSERT INTO approval_cards (business_id, agent_key, type, title, context, options, default_option, expires_at) VALUES ($1, 'nudge', 'review_reply', $2, $3, $4, 'no', now() + interval '7 days')`,
    [
      biz,
      JSON.stringify({ key: 'card.new_review', params: { customer: 'Nila', stars: 4 } }),
      JSON.stringify({ channel: 'google_business_profile', reviewId: review, review: 'Lovely cut, small wait.', suggestedReply: 'Thank you, Nila!' }),
      JSON.stringify([{ key: 'post', label: 'card.option.post', style: 'primary', outcome: 'approved' }, { key: 'no', label: 'card.option.dont_send', style: 'secondary', outcome: 'rejected' }]),
    ],
  );
  await c.query('COMMIT');
  await c.end();

  await signIn(page, SEED.salon);
  const card = page.locator('[data-card-type="review_reply"]').filter({ hasText: 'Nila' });
  await expect(card).toBeVisible();
  const box = card.getByTestId('review-reply');
  if (!(await box.isVisible())) await card.getByRole('button').first().click();
  await expect(box).toHaveValue('Thank you, Nila!');
  await box.fill('');
  await expect(card.getByRole('button', { name: 'Post', exact: true })).toBeDisabled();
  await box.fill('Thank you, Nila! See you soon.');
  if (process.env.SHOTS) {
    await card.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.SHOTS}/review.png` });
  }
  const sent = page.waitForRequest((r) => /\/bridge\/cards\/.+\/decide$/.test(r.url()) && r.method() === 'POST');
  await card.getByRole('button', { name: 'Post', exact: true }).click();
  expect((await sent).postDataJSON()).toEqual({ option: 'post', value: 'Thank you, Nila! See you soon.' });
  await expect(card).toHaveCount(0);
});
