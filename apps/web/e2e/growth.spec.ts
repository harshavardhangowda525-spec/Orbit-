import { test, expect, type APIRequestContext } from '@playwright/test';
import { signIn, SEED, SEED_PASSWORD } from './helpers';

const API = process.env.API_URL ?? 'http://localhost:4000';

/** Signed-in API calls as a seeded owner (for setup the UI test doesn't cover). */
async function owner(request: APIRequestContext, email: string) {
  const r = await (await request.post(`${API}/auth/login`, { data: { email, password: SEED_PASSWORD } })).json();
  const me = await (await request.get(`${API}/auth/me`, { headers: { authorization: `Bearer ${r.token}` } })).json();
  const headers = { authorization: `Bearer ${r.token}`, 'x-business-id': me.businesses[0].id };
  return {
    slug: me.businesses[0].slug as string,
    get: (p: string) => request.get(`${API}${p}`, { headers }).then((x) => x.json()),
    patch: (p: string, data: object) => request.patch(`${API}${p}`, { headers, data }).then((x) => x.json()),
    post: (p: string, data: object = {}) => request.post(`${API}${p}`, { headers, data }).then((x) => x.json()),
  };
}

test('first sign-in: the welcome video, then a 5-step guided tour; it does not come back', async ({ page, request }) => {
  const gym = await owner(request, SEED.gym);
  await gym.patch('/guides', { welcomeDismissed: false, tourDone: false, videoSeen: false });
  try {
    await signIn(page, SEED.gym);
    const welcome = page.getByTestId('welcome');
    await expect(welcome).toContainText('Meet your Crew in 30 seconds');
    await page.getByTestId('welcome-play').click();
    await expect(page.getByTestId('welcome-video')).toContainText('Customers message all day');
    await page.getByTestId('welcome-video').getByRole('button', { name: 'Close' }).click();
    await page.getByTestId('welcome-tour').click();
    await expect(welcome).toBeHidden();
    const tip = page.getByTestId('tour-tip');
    await expect(tip).toContainText('Your Pulse');
    await page.getByTestId('tour-next').click();
    await expect(tip).toContainText('Your Crew');
    for (let i = 0; i < 5 && (await page.getByTestId('tour-next').count()); i++) await page.getByTestId('tour-next').click();
    await expect(page.getByTestId('tour-finish')).toContainText('You’re ready');
    await page.getByRole('button', { name: 'Go to my Bridge' }).click();
    await page.reload();
    await expect(page.getByTestId('pulse')).toBeVisible();
    await expect(page.getByTestId('welcome')).toHaveCount(0);
    expect((await gym.get('/guides')).state).toMatchObject({ tourDone: true, welcomeDismissed: true, videoSeen: true });
  } finally {
    await gym.patch('/guides', { welcomeDismissed: true, tourDone: true });
  }
});

test('Learn Orbit: “Show me” opens the right screen, points at the thing, and ticks the guide', async ({ page, request }) => {
  const salon = await owner(request, SEED.salon);
  await salon.patch('/guides', { resetGuides: true });
  await signIn(page, SEED.salon);
  await page.goto('/bridge?view=learn');
  await expect(page.getByTestId('learn-view')).toContainText('0 of 8 done');
  await expect(page.getByTestId('learn-view')).toContainText('Learn Orbit');
  await page.getByTestId('guide-qr').click();
  await expect(page.getByTestId('qr-kit')).toBeVisible();
  await expect(page.getByTestId('tour-tip')).toContainText('Put a QR on the counter');
  await page.getByTestId('tour-next').click();
  await expect.poll(async () => (await salon.get('/guides')).state.done).toContain('qr');
  await page.goto('/bridge?view=learn');
  await expect(page.getByTestId('guide-qr')).toHaveAttribute('aria-label', /Done/);
});

test('Grow: invite link to share on WhatsApp; counter QR with the shop’s UPI ID, and the page customers see', async ({ page, browser }) => {
  await signIn(page, SEED.salon);
  await page.goto('/bridge?view=grow');
  await expect(page.getByTestId('invite-friend')).toBeVisible();
  await page.getByTestId('invite-open').click();
  await expect(page.getByTestId('refer-link')).toHaveValue(/\/r\/[A-Z0-9]{4,}$/);
  await expect(page.getByTestId('refer-whatsapp')).toHaveAttribute('href', /^https:\/\/wa\.me\/\?text=/);
  await page.getByRole('button', { name: 'Close' }).click();
  const kit = page.getByRole('dialog');
  await page.getByTestId('qr-upi-open').click();
  await kit.getByTestId('qr-upi').fill('not a upi');
  await kit.getByRole('button', { name: 'Save' }).click();
  await expect(kit).toContainText('does not look like a UPI ID');
  await kit.getByTestId('qr-upi').fill('glowstudio@okaxis');
  await kit.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('qr-upi-open')).toContainText('glowstudio@okaxis');
  await page.getByTestId('qr-print-open').click();
  await kit.getByRole('button', { name: 'Door sticker' }).click();
  await expect(kit.getByTestId('qr-print')).toHaveAttribute('href', '/print/qr?format=sticker');
  await page.getByRole('button', { name: 'Close' }).click();

  // What a customer sees after scanning.
  await page.getByTestId('invite-open').click();
  const code = (await page.getByTestId('refer-link').inputValue()).split('/r/')[1];
  const customer = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await customer.goto(`/s/glow-studio`);
  await expect(customer.getByTestId('scan-page')).toContainText('Glow Studio');
  await expect(customer.getByTestId('scan-book')).toHaveAttribute('href', /\/glow-studio$/);
  await customer.getByTestId('scan-pay').click();
  await customer.getByTestId('scan-amount').fill('450');
  await customer.getByRole('button', { name: 'Pay with UPI' }).click();
  await expect(customer.getByTestId('scan-upi').getByRole('link', { name: 'Open UPI app' })).toHaveAttribute('href', /^upi:\/\/pay\?pa=glowstudio%40okaxis.*am=450\.00/);

  // A friend opening the invite link.
  await customer.goto(`/r/${code}`);
  await expect(customer.getByTestId('referral-landing')).toContainText('Glow Studio invited you to Orbit');
  await expect(customer.getByTestId('ref-start')).toHaveAttribute('href', new RegExp(`/login\\?ref=${code}`));
});

test('Team: the owner makes a WhatsApp invite link; the person joins and gets their own “My day”', async ({ page, browser }) => {
  await signIn(page, SEED.salon);
  await page.goto('/bridge?view=team');
  await page.getByTestId('team-new').click();
  await page.getByTestId('team-invite').click();
  const link = await page.getByTestId('team-link').getByRole('textbox').inputValue();
  expect(link).toMatch(/\/join\/[A-Za-z0-9_-]{20,}$/);
  await expect(page.getByTestId('team-link').getByRole('link', { name: 'Send on WhatsApp' })).toHaveAttribute('href', /^https:\/\/wa\.me\//);

  const staff = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await staff.goto(new URL(link).pathname);
  await expect(staff.getByTestId('join-page')).toContainText('Join Glow Studio on Orbit');
  await staff.getByTestId('join-signin').click();
  // This is a full page load: a tap before the page is ready does nothing, so tap until the tab has switched.
  const signUp = staff.getByRole('tab', { name: 'Create account' });
  await expect(async () => {
    await signUp.click();
    await expect(signUp).toHaveAttribute('aria-selected', 'true', { timeout: 500 });
  }).toPass();
  await staff.getByLabel('Email address').fill(`staff-${Date.now()}@example.com`);
  await staff.getByLabel('Password').fill('test-password-123');
  await staff.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(staff).toHaveURL(/\/join\//);
  await staff.getByTestId('join-accept').click();
  await expect(staff.getByTestId('my-day')).toBeVisible();
  await expect(staff.getByTestId('staff-home')).toContainText('You collected');
  // Staff never get the owner's Bridge.
  await expect(staff.getByTestId('pulse')).toHaveCount(0);
});

test('Alerts: what to hear about and quiet hours are saved per person', async ({ page }) => {
  await signIn(page, SEED.salon);
  await page.goto('/bridge?view=alerts');
  const view = page.getByTestId('alerts-view');
  await expect(view).toContainText('Quiet hours');
  const bookings = page.getByTestId('alerts-bookings');
  if (!(await bookings.isChecked())) {
    await bookings.check();
    await expect(bookings).toBeChecked();
    await page.waitForTimeout(500);
  }
  await bookings.uncheck();
  await page.reload();
  await expect(page.getByTestId('alerts-bookings')).not.toBeChecked();
  await page.getByTestId('alerts-bookings').check();
  await expect(page.getByTestId('alerts-bookings')).toBeChecked();
});
