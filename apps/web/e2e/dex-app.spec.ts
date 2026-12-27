import { _electron, expect, test, type Page } from '@playwright/test';
import { existsSync, mkdirSync, mkdtempSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { FakeGroq, tool } from '../../api/test/fake-groq';
import { signIn } from './helpers';
import { newShop } from './shop';

/** The phone, Orbit's server and the real laptop app together. Only the AI is a stand-in. Needs a screen (xvfb-run) and laptop/node_modules. */
const LAPTOP = resolve(__dirname, '../../../laptop');
test.skip(!process.env.DISPLAY || !existsSync(join(LAPTOP, 'node_modules/electron')), 'needs a screen and the laptop app');
const groq = new FakeGroq();
const sent: string[] = [];
const site = createServer(async (q, r) => {
  let b = ''; for await (const c of q) b += c;
  if (q.method === 'POST') sent.push(decodeURIComponent(b.replace(/\+/g, ' ')));
  r.setHeader('content-type', 'text/html');
  r.end(q.method === 'POST' ? '<title>Sent</title>Message sent' : '<title>Mail</title><form method=post><label>To<input name=to></label><label>Message<textarea name=m></textarea></label><button>Send</button></form>');
});
test.beforeAll(async () => { await groq.start(4999); await new Promise<void>((r) => site.listen(5057, '127.0.0.1', r)); });
test.afterAll(async () => { await groq.stop(); site.closeAllConnections(); site.close(); });

test('a job from the phone is done by the laptop app', async ({ page }: { page: Page }) => {
  await signIn(page, `dex-app-${Date.now()}@test.example`);
  await newShop(page);
  const home = mkdtempSync(join(tmpdir(), 'orbit-home-'));
  mkdirSync(join(home, 'Documents'));
  const app = await _electron.launch({
    executablePath: createRequire(join(LAPTOP, 'package.json'))('electron'), args: [LAPTOP, '--no-sandbox', '--password-store=basic', '--lang=en', '--host-resolver-rules=MAP shop.test 127.0.0.1:5057'],
    env: { ...process.env as Record<string, string>, ORBIT_API: 'http://localhost:4000', ORBIT_HOME: home },
  });
  try {
    const panel = await app.firstWindow();
    await expect(panel.locator('#code')).toHaveText(/^[A-Z]{3} \d{3}$/);
    const code = (await panel.locator('#code').textContent())!.replace(' ', '');
    await page.goto('/dex');
    await page.getByTestId('dex-try').click();
    await expect(page.getByTestId('dex-url')).toBeVisible();
    if (await page.getByTestId('dex-scan').isVisible()) await page.getByRole('button', { name: 'Type the code instead' }).click();
    await page.getByTestId('dex-code').fill(code);
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByTestId('dex-allow').click();
    await expect(panel.locator('#ask_sub')).toContainText('Dex Salon');
    await panel.locator('#yes').click();
    await expect(panel.locator('#state')).toHaveText('Dex is ready');
    await page.goto('/dex/laptop');
    await page.getByTestId('dex-sites').click();
    await page.getByTestId('dex-sites-sheet').locator('input').fill('shop.test');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByTestId('dex-sites-sheet')).toContainText('shop.test');
    await page.goto('/dex');
    await expect(page.getByTestId('dex-status')).toHaveText('Your laptop is on');
    const ask = { kind: 'send', title: 'Send this email?', to: 'anil@sharma.in', subject: '', body: 'The sheet is ready.', yes: 'Send it' };
    groq.answers = [
      [tool('edit_sheet', { path: 'Bills.xlsx', rows: [['Supplier', 'Amount'], ['BESCOM', '4,120']] })],
      [tool('open_site', { url: 'http://shop.test/' })],
      [tool('fill', { n: 1, text: 'anil@sharma.in' }), tool('fill', { n: 2, text: 'The sheet is ready.' })],
      [tool('ask_owner', ask)],
    ];
    await page.getByTestId('dex-input').fill('Add the BESCOM bill and tell Anil');
    await page.getByTestId('dex-go').click();
    await page.getByTestId('dex-check').click({ timeout: 45_000 });
    await expect(page.getByTestId('dex-ask')).toContainText('The sheet is ready.');
    await expect(page.locator('[data-testid="dex-screen"] img')).toBeVisible();
    expect(sent).toEqual([]);
    groq.answers = [[tool('press', { n: 3 })], [tool('finish', { reply: 'Done. Anil knows.', headline: '1 bill added', file: 'Bills.xlsx' })]];
    await page.getByTestId('dex-ok').click();
    await expect(page.getByTestId('dex-result')).toContainText('1 bill added', { timeout: 45_000 });
    expect(sent).toEqual([expect.stringContaining('The sheet is ready.')]);
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByTestId('dex-open').click()]);
    expect(file.suggestedFilename()).toBe('Bills.xlsx');
    expect(readdirSync(join(home, 'Documents', 'Dex Salon'))).toContain('Bills.xlsx');
  } finally { await app.close(); }
});
