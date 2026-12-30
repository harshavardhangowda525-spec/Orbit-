import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { FakeGroq, tool } from '../../api/test/fake-groq';
import { signIn } from './helpers';
import { newShop } from './shop';

/**
 * Dex on the phone, with a stand-in for Groq and for the laptop app.
 * The API must run with ORBIT_BILLING_MODE=test, GROQ_API_KEY=test and GROQ_BASE_URL=http://127.0.0.1:4999.
 */
const API = process.env.API_URL ?? 'http://localhost:4000';
const groq = new FakeGroq();
test.beforeAll(async () => { await groq.start(4999); });
test.afterAll(async () => { await groq.stop(); });

class Laptop {
  key = '';
  private code = { code: '', secret: '' };
  shot = '';
  constructor(private r: APIRequestContext, private machine = randomUUID()) {}
  private async post(path: string, data: object) {
    const x = await this.r.post(`${API}${path}`, { data, headers: this.key ? { authorization: `Laptop ${this.key}` } : {} });
    expect(x.ok(), `${path}: ${await x.text()}`).toBeTruthy();
    return x.json();
  }
  async show() { this.key = ''; this.code = await this.post('/dex/pair/start', { name: 'Meera’s laptop', os: 'windows', machine: this.machine }); return this.code.code; }
  async joined() { this.key = (await this.post('/dex/pair/poll', this.code)).key; expect(this.key).toBeTruthy(); }
  state = (b: object = {}) => this.post('/dex/app/state', { folder: 'Glow Studio', ...b });
  bye = () => this.post('/dex/app/bye', {});
  act = (id: string, what: string) => this.post(`/dex/app/jobs/${id}/act`, { do: what });
  step = (id: string, b: object) => this.post(`/dex/app/jobs/${id}/step`, b);
  /** Carry out whatever Dex asks until it stops asking. */
  async work() {
    const { job } = await this.state();
    let r = await this.step(job.id, { seq: job.seq });
    for (let i = 0; i < 12 && r.actions.length; i++) {
      r = await this.step(job.id, { seq: r.seq, shot: this.shot, pointer: { x: 0.62, y: 0.52 }, results: r.actions.map((a: any) => ({ id: a.id, ...(a.name === '_file' ? { file: { name: 'Bills.xlsx', data: Buffer.from('sheet').toString('base64') } } : { text: 'Page: Bills\n[4] button "Send"' }) })) });
    }
    return r;
  }
}
/** A picture of a laptop screen, drawn by the browser. */
const picture = (page: Page) => page.evaluate(() => {
  const c = document.createElement('canvas');
  [c.width, c.height] = [1280, 800];
  const g = c.getContext('2d')!;
  g.fillStyle = '#cfe0f7'; g.fillRect(0, 0, 1280, 800);
  g.fillStyle = '#fff'; g.fillRect(60, 90, 420, 340); g.fillRect(520, 140, 700, 420);
  g.fillStyle = '#0b0b0f'; g.font = '26px sans-serif';
  ['Sharma Beauty Supplies', 'BESCOM', 'Airtel Xstream'].forEach((x, i) => { g.fillText(x, 90, 150 + i * 60); g.fillText(x, 550, 200 + i * 60); });
  return c.toDataURL('image/jpeg', 0.8).split(',')[1]!;
});
const STEPS = ['Find the bills in your email', 'Fill in the bills sheet', 'Email Anil Kumar'];
const steps = (at: number, doing: string, note?: string) => tool('set_steps', { title: 'Bills to the sheet', doing, note, steps: STEPS.map((t, i) => ({ t, s: i < at ? 'done' : i === at ? 'doing' : 'todo' })) });
const shots = process.env.DEX_SHOTS;
const snap = async (page: Page, name: string) => { if (shots) { await page.waitForTimeout(700); await page.screenshot({ path: `${shots}/${name}.png` }); } };

test('Dex: price, connect a laptop, a job watched and checked, undo, weekly, asleep, settings, paying, disconnect', async ({ page, request }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (shots) await page.setViewportSize({ width: 390, height: 844 });
  const lap = new Laptop(request);
  await signIn(page, `dex-${Date.now()}@test.example`);
  await newShop(page);
  lap.shot = await picture(page);

  await page.goto('/dex');
  await expect(page.getByTestId('dex-plan')).toContainText('₹2,499');
  await snap(page, 'Plan');
  await page.getByTestId('dex-try').click();
  await expect(page.getByTestId('dex-url')).toContainText('/laptop');
  await snap(page, 'Pair');

  // The code, typed: then the phone says yes, then the laptop.
  const code = await lap.show();
  if (await page.getByTestId('dex-scan').isVisible()) await page.getByRole('button', { name: 'Type the code instead' }).click();
  await page.getByTestId('dex-code').fill(`${code.slice(0, 3)} ${code.slice(3)}`.toLowerCase());
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByTestId('dex-connect')).toContainText('Meera’s laptop');
  await page.getByTestId('dex-allow').click();
  await expect(page.getByTestId('dex-connected')).toBeVisible();
  await lap.joined();
  await lap.state();
  await page.getByRole('link', { name: 'Go to Dex' }).click();
  await expect(page.getByTestId('dex-yes')).toBeVisible();
  await lap.state({ accept: true });
  await expect(page.getByTestId('dex-status')).toHaveText('Your laptop is on');
  await expect(page.getByTestId('dex-idea')).toHaveCount(3);
  await snap(page, 'Chat');

  // A job: idea → words in the box → sent.
  await page.getByTestId('dex-idea').first().click();
  await expect(page.getByTestId('dex-input')).toHaveValue(/bills sheet/);
  groq.answers = [
    [steps(1, 'Filling in the bills sheet', 'Bill 2 of 3'), tool('look')],
    [tool('ask_owner', { kind: 'send', title: 'Send this email to Anil?', to: 'Anil Kumar, accountant', subject: 'Bills, 22 to 24 December', body: 'Hi Anil, three new bills this week, ₹11,199 in all. The sheet is attached.\nMeera, Glow Studio', files: ['Bills sheet, 3 new rows'], yes: 'Send it' })],
  ];
  await page.getByTestId('dex-go').click();
  await expect(page.getByTestId('dex-typing')).toBeVisible();
  const { job } = await lap.state();
  const first = await lap.step(job.id, { seq: job.seq });
  expect(first.actions[0].name).toBe('look');
  await page.getByTestId('dex-watch').click();
  await expect(page.getByTestId('dex-watch-page')).toContainText('Bill 2 of 3');
  await lap.step(job.id, { seq: first.seq, shot: lap.shot, pointer: { x: 0.62, y: 0.52 } });
  await expect(page.locator('[data-testid="dex-screen"] img')).toBeVisible();
  await snap(page, 'Watch');
  await page.getByTestId('dex-pause').click();
  await expect(page.getByTestId('dex-resume')).toBeVisible();
  expect((await lap.state()).job.status).toBe('paused');
  await page.getByTestId('dex-resume').click();
  await expect(page.getByTestId('dex-pause')).toBeVisible();

  // It asks; the owner changes the words, then says yes.
  expect((await lap.work()).status).toBe('asking');
  await page.goto('/dex');
  // The owner's own yes stands in the list, and is not ticked yet.
  await expect(page.getByTestId('dex-asks').locator('[aria-current=step]')).toHaveText('Your yes');
  await snap(page, 'Asks');
  await page.getByTestId('dex-check').click();
  await expect(page.getByTestId('dex-ask')).toContainText('three new bills');
  await expect(page.locator('[data-testid="dex-screen"] img')).toBeVisible();
  await snap(page, 'Check');
  await page.getByTestId('dex-change').click();
  await expect(page.getByTestId('dex-input')).toHaveAttribute('placeholder', 'What should Dex change?');
  groq.answers = [[tool('ask_owner', { kind: 'send', title: 'Send this email to Anil?', to: 'Anil Kumar', subject: 'Bills', body: 'Hi Anil, happy new year.' })]];
  await page.getByTestId('dex-input').fill('Say happy new year');
  await page.getByTestId('dex-go').click();
  await expect(page.getByTestId('dex-asks')).toHaveCount(0);
  expect((await lap.work()).status).toBe('asking');
  await page.getByTestId('dex-check').click();
  await expect(page.getByTestId('dex-ask')).toContainText('happy new year');
  await page.getByTestId('dex-ok').click();
  await expect(page.getByTestId('dex-chat')).toBeVisible();
  groq.answers = [
    [tool('press', { n: 4 })],
    [tool('finish', { reply: 'Done. Anil has the sheet.', headline: '3 bills added', total: '₹11,199', facts: [{ label: 'Sharma Beauty Supplies', value: '₹5,900' }, { label: 'BESCOM', value: '₹4,120' }, { label: 'Airtel Xstream', value: '₹1,179' }], undo: 'Remove the 3 rows added to Bills.xlsx', file: 'Bills.xlsx' })],
  ];
  const sent = await lap.step(job.id, { seq: (await lap.state()).job.seq });
  expect(sent.grants).toEqual([expect.objectContaining({ kind: 'send', to: 'Anil Kumar' })]);
  expect((await lap.work()).status).toBe('done');
  await expect(page.getByTestId('dex-result')).toContainText('₹11,199');
  await expect(page.getByTestId('dex-result').locator('li:not(.s2)')).toHaveCount(0);
  await snap(page, 'Done');
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByTestId('dex-open').click()]);
  expect(file.suggestedFilename()).toBe('Bills.xlsx');

  // Every week.
  await page.getByTestId('dex-every').click();
  await page.getByTestId('dex-when').locator('select').selectOption({ label: 'Friday' });
  await page.getByTestId('dex-when-save').click();
  await expect(page.getByTestId('dex-repeat')).toContainText('Fridays, 6 pm');
  await expect(page.getByTestId('dex-job')).toHaveCount(1);
  await snap(page, 'Jobs');
  await page.getByRole('switch', { name: 'Bills to the sheet' }).uncheck();
  await expect(page.getByRole('switch', { name: 'Bills to the sheet' })).not.toBeChecked();

  // Undo is a job of its own; stop it.
  await page.goto('/dex');
  await page.getByTestId('dex-undo').click();
  await expect(page.getByTestId('dex-typing')).toBeVisible();
  groq.answers = [[tool('look')]];
  await lap.step((await lap.state()).job.id, { seq: 0 });
  await expect(page.getByTestId('dex-now')).toBeVisible();
  await page.getByTestId('dex-stop').click();
  await expect(page.getByTestId('dex-now')).toHaveCount(0);
  await expect(page.getByTestId('dex-says').last()).toContainText('Stopped');
  expect((await lap.state()).job).toBeNull();

  // Asleep.
  await lap.bye();
  await expect(page.getByTestId('dex-status')).toHaveText('Your laptop is asleep');
  await page.getByTestId('dex-input').fill('Send Priya the bridal price list from my laptop.');
  await page.getByTestId('dex-go').click();
  await expect(page.getByTestId('dex-asleep')).toBeVisible();
  await snap(page, 'Asleep');
  await page.getByTestId('dex-awake').check({ force: true });
  await expect(page.getByTestId('dex-awake')).toHaveCount(0);
  await page.getByTestId('dex-wait').click();
  await expect(page.getByTestId('dex-waiting')).toBeVisible();
  // It wakes: the page has a password, so the owner signs in there. That was the third free job.
  const woke = await lap.state();
  groq.answers = [[tool('look')], [tool('need_sign_in', { what: 'your email' })]];
  await lap.work();
  await expect(page.getByTestId('dex-signin')).toContainText('sign in to your email');
  groq.answers = [[tool('finish', { reply: 'Sent to Priya.' })]];
  await lap.act(woke.job.id, 'signed_in');
  await lap.work();
  await expect(page.getByTestId('dex-says').last()).toHaveText('Sent to Priya.');

  // Free jobs are used up: add Dex (test payment), and go on.
  await page.getByTestId('dex-input').fill('One more');
  await page.getByTestId('dex-go').click();
  await expect(page.getByTestId('dex-buy')).toBeVisible();
  await page.getByTestId('dex-buy').click();
  await page.getByTestId('test-pay').click();
  await expect(page.getByTestId('dex-chat')).toBeVisible();

  // Just talking: an answer at once and no job. Something Orbit has no ready words for goes to Dex, still without a job card.
  const says = async (words: string) => { await page.getByTestId('dex-input').fill(words); await page.getByTestId('dex-go').click(); await expect(page.getByTestId('dex-me').last()).toHaveText(words); };
  await says('Hey, how are you buddy?');
  await expect(page.getByTestId('dex-says').last()).toHaveText(/good|great/i);
  expect((await lap.state()).job).toBeNull();
  await says('Tell me a joke');
  await expect(page.getByTestId('dex-typing')).toBeVisible();
  await expect(page.getByTestId('dex-now')).toHaveCount(0);
  await snap(page, 'Typing');
  groq.answers = [[tool('finish', { reply: 'Why did the sheet blush? It saw the cells.' })]];
  await lap.work();
  await expect(page.getByTestId('dex-says').last()).toContainText('blush');
  await expect(page.getByTestId('dex-typing')).toHaveCount(0);
  await expect(page.getByTestId('dex-every')).toHaveCount(0); // nothing to repeat about a joke
  await snap(page, 'Talk');

  // What Dex may use, and its websites.
  await page.getByTestId('dex-laptop-open').click();
  await expect(page.getByTestId('dex-laptop')).toContainText('Only the “Glow Studio” folder');
  await snap(page, 'Laptop');
  await page.getByRole('switch', { name: 'Dex can use Email' }).uncheck();
  await expect.poll(async () => (await lap.state()).settings.email).toBe(false);
  await page.getByTestId('dex-sites').click();
  await page.getByTestId('dex-sites-sheet').locator('input').fill('https://www.indiamart.com/x');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByTestId('dex-sites-sheet')).toContainText('indiamart.com');
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByTestId('dex-jobs-open').click();
  await expect(page.getByTestId('dex-month')).toContainText('2 of 40');
  await page.getByTestId('dex-cancel').click();
  await page.getByTestId('dex-cancel-yes').click();
  await expect(page.getByTestId('dex-month')).toContainText('Dex ends');

  // Cut the laptop off.
  await page.goto('/dex/laptop');
  await page.getByTestId('dex-disconnect').click();
  await page.getByTestId('dex-disconnect-yes').click();
  await expect(page.getByTestId('dex-plan')).toBeVisible();
  expect((await request.post(`${API}/dex/app/state`, { data: {}, headers: { authorization: `Laptop ${lap.key}` } })).status()).toBe(401);
  expect(groq.wrong).toEqual([]);
  expect(errors).toEqual([]);
});

test('The laptop page offers the right app, and Dex is in the menu', async ({ browser, page }) => {
  await page.goto('/laptop');
  await expect(page.getByRole('heading', { name: 'Open this page on your laptop' })).toBeVisible();
  const win = await browser.newContext({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140 Safari/537.36', viewport: { width: 1280, height: 800 }, isMobile: false });
  const p = await win.newPage();
  await p.goto(new URL('/laptop', page.url()).href);
  if (process.env.NEXT_PUBLIC_LAPTOP_APP === '1') {
    await expect(p.getByTestId('get-windows')).toHaveClass(/main/);
    await expect(p.getByTestId('get-windows')).toHaveAttribute('href', /Windows\.exe$/);
  } else await expect(p.getByTestId('laptop-app')).toContainText('Coming soon');
  if (shots) await p.screenshot({ path: `${shots}/LaptopPage.png` });
  await win.close();
  await signIn(page, 'meera@glowstudio.example');
  await page.locator('.me-btn').first().click();
  await page.locator('.more-item[data-nav="dex"]').click();
  await expect(page.getByTestId('dex-plan').or(page.getByTestId('dex-page'))).toBeVisible();
});
