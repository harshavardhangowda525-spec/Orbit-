import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Client } from 'pg';
import request from 'supertest';
import { adminApi, appDb, asTenant, bootApp, onboard, upgrade } from './helpers';

describe('Phase 6: premium experience by plan', () => {
  let app: NestExpressApplication;
  let db: Client;
  let biz: Awaited<ReturnType<typeof onboard>>;
  let admin: Awaited<ReturnType<typeof adminApi>>;

  beforeAll(async () => {
    app = await bootApp();
    db = await appDb();
    biz = await onboard(app, 'salon', 'Velvet Salon');
    admin = await adminApi(app);
  });

  afterAll(async () => {
    await db.end();
    await app.close();
  });

  it('Free plan has all three looks (Orbit, Liquid, Dark), refuses retired looks, and returns real-data lock previews', async () => {
    const res = await biz.api.get('/experience').expect(200);
    expect(res.body.plan.code).toBe('free');
    expect(res.body.plan.experience.badge).toBe('none');
    expect(res.body.appearance.effectiveTheme).toBe('liquid');
    expect(res.body.wins).toBeNull();
    expect(res.body.morningStory).toBeNull();

    expect(res.body.plan.experience.themes).toEqual(['light', 'liquid', 'space']);

    // Free can switch to Dark, then to Orbit (light)
    const dark = await biz.api.patch('/experience/appearance', { theme: 'space' }).expect(200);
    expect(dark.body.appearance.theme).toBe('space');
    const light = await biz.api.patch('/experience/appearance', { theme: 'light' }).expect(200);
    expect(light.body.appearance.theme).toBe('light');

    // Retired looks can no longer be chosen, on any plan
    for (const old of ['midnight', 'sunrise', 'forest', 'festive', 'brand']) {
      await biz.api.patch('/experience/appearance', { theme: old }).expect(400);
    }
    // Free cannot pick characters avatar (Pro+) or brandColor (Business+)
    await biz.api.patch('/experience/appearance', { avatarStyle: 'characters' }).expect(403);
    await biz.api.patch('/experience/appearance', { brandColor: '#FF5500' }).expect(403);
    await biz.api.get('/experience/report').expect(403);

    // Friendly real-data preview for a locked feature
    const prev = await biz.api.get('/experience/preview/vox').expect(200);
    expect(prev.body.plan.code).toBe('pro');
    expect(prev.body.headline.key).toBe('exp.lock.vox_headline');
    expect(prev.body.body.key).toBe('exp.lock.vox_body');
  });

  it('Appearance edits are undoable for 24h via trust versions', async () => {
    const changes = await biz.api.get('/trust/changes').expect(200);
    const appChange = changes.body.find((c: any) => c.entity === 'appearance' && !c.revertedAt);
    expect(appChange).toBeTruthy();

    await biz.api.post(`/trust/changes/${appChange.id}/undo`, {}).expect(201);

    const after = await biz.api.get('/experience').expect(200);
    expect(after.body.appearance.theme).toBe('space'); // back to the look before the last change
  });

  it('An owner whose saved look was retired sees the nearest of the three, and the saved value is not rewritten', async () => {
    for (const [old, now] of [['midnight', 'space'], ['festive', 'space'], ['brand', 'light']] as const) {
      await asTenant(db, biz.businessId, async () => {
        await db.query(`UPDATE business_profiles SET appearance = jsonb_set(COALESCE(appearance, '{}'::jsonb), '{theme}', to_jsonb($1::text))`, [old]);
      });
      const exp = (await biz.api.get('/experience').expect(200)).body;
      expect(exp.appearance.theme).toBe(now);
      expect(exp.appearance.effectiveTheme).toBe(now);
      expect(exp.activeFestival ?? null).toBeNull();
      const raw = await asTenant(db, biz.businessId, async () => (await db.query(`SELECT appearance->>'theme' AS theme FROM business_profiles`)).rows[0].theme);
      expect(raw).toBe(old);
    }
    await biz.api.patch('/experience/appearance', { theme: 'liquid' }).expect(200);
  });

  it('Upgrading Free → Pro records plan_change via trigger, shows celebration once, unlocks Morning Story', async () => {
    await upgrade(app, biz.businessId, 'pro');

    const bridge = await biz.api.get('/bridge').expect(200);
    const exp = bridge.body.experience;
    expect(exp.plan.code).toBe('pro');
    expect(exp.plan.experience.badge).toBe('shine');
    expect(exp.plan.experience.perks).toContain('heroTrails');
    expect(exp.plan.experience.perks).toContain('morningStory');
    expect(exp.wins).toBeTruthy();
    expect(exp.morningStory).toBeTruthy();
    expect(exp.planChange).toBeTruthy();
    expect(exp.planChange.direction).toBe('up');
    expect(exp.planChange.fromPlan).toBe('free');
    expect(exp.planChange.toPlan).toBe('pro');
    expect(exp.planChange.seenAt).toBeNull();
    expect(exp.planChange.newAgents).toEqual(expect.arrayContaining(['vox', 'nudge', 'ledger', 'spark']));
    expect(exp.planChange.highlights.length).toBeGreaterThanOrEqual(2);
    expect(exp.planChange.checklist.length).toBeGreaterThanOrEqual(2);

    // No more "try a new theme" item: every plan already has every look
    expect(exp.planChange.checklist.find((i: any) => i.key === 'try_theme')).toBeUndefined();

    // Pro can switch to Dark + characters avatar (the avatar auto-ticks its checklist item)
    await biz.api.patch('/experience/appearance', { theme: 'space', avatarStyle: 'characters' }).expect(200);

    // Mark celebration seen -> seenAt set so it only celebrates once
    await biz.api.post(`/experience/plan-change/${exp.planChange.id}/seen`, {}).expect(201);

    // Tick a checklist item explicitly
    await biz.api.post(`/experience/plan-change/${exp.planChange.id}/tick`, { item: 'try_story' }).expect(201);

    const after = await biz.api.get('/experience').expect(200);
    expect(after.body.planChange.seenAt).toBeTruthy();
    expect(after.body.planChange.checklist.find((i: any) => i.key === 'try_avatar')?.done).toBe(true);
    expect(after.body.planChange.checklist.find((i: any) => i.key === 'try_story')?.done).toBe(true);
  });

  it('Downgrading Pro → Free records calm downgrade and keeps the chosen look (every plan has all three) without deleting data', async () => {
    await upgrade(app, biz.businessId, 'free');

    const exp = (await biz.api.get('/experience').expect(200)).body;
    expect(exp.plan.code).toBe('free');
    expect(exp.appearance.theme).toBe('space'); // stored choice kept
    expect(exp.appearance.effectiveTheme).toBe('space'); // Dark is on Free too
    expect(exp.appearance.effectiveAvatar).toBe('initials');
    expect(exp.planChange.direction).toBe('down');
    expect(exp.planChange.seenAt).toBeNull();
    expect(exp.planChange.themeReset).toBe(false);
    expect(exp.planChange.pausedAgents).toContain('vox');

    await biz.api.post(`/experience/plan-change/${exp.planChange.id}/seen`, {}).expect(201);
    const after = (await biz.api.get('/experience').expect(200)).body;
    expect(after.planChange).toBeNull(); // downgrade banner disappears once seen
  });

  it('Business plan unlocks brand colour, branches constellation, Success Manager from platform_settings, monthly report, and milestones', async () => {
    await admin.put('/admin/settings/support.success_manager', {
      value: { name: 'Ananya Rao', role: 'Business Success Manager', phone: '+919876543210', whatsapp: '919876543210', email: 'ananya@orbit.example' },
    }).expect(200);

    await upgrade(app, biz.businessId, 'business');

    await asTenant(db, biz.businessId, async () => {
      await db.query(`INSERT INTO locations (name, address) VALUES ('Indiranagar', '100ft Rd'), ('Koramangala', '80ft Rd')`);
      await db.query(`INSERT INTO payments (amount, status, paid_at) VALUES (105000, 'paid', now())`);
    });

    await biz.api.patch('/experience/appearance', { brandColor: '#D97706' }).expect(200);

    const exp = (await biz.api.get('/experience').expect(200)).body;
    expect(exp.plan.experience.badge).toBe('metal');
    expect(exp.appearance.effectiveTheme).toBe('space');
    expect(exp.appearance.effectiveBrandColor).toBe('#D97706');
    expect(exp.locations.map((l: any) => l.name)).toEqual(expect.arrayContaining(['Indiranagar', 'Koramangala']));
    expect(exp.successManager?.name).toBe('Ananya Rao');
    expect(exp.milestones.unseen?.key).toBe('earned_1lakh');

    await biz.api.post(`/experience/milestones/${exp.milestones.unseen.id}/seen`, {}).expect(201);
    const afterM = (await biz.api.get('/experience').expect(200)).body;
    expect(afterM.milestones.unseen).toBeNull();

    const rep = await biz.api.get('/experience/report').expect(200);
    expect(rep.body.revenue).toBeGreaterThanOrEqual(105000);
    expect(rep.body.whiteLabel).toBe(false);
  });

  it('Enterprise plan enables white-label and removes Orbit branding on public website', async () => {
    await upgrade(app, biz.businessId, 'enterprise');
    const exp = (await biz.api.get('/experience').expect(200)).body;
    expect(exp.plan.whiteLabel).toBe(true);

    const pub = await request(app.getHttpServer()).get(`/public/businesses/${biz.slug}`).expect(200);
    expect(pub.body.whiteLabel).toBe(true);
    expect(pub.body.poweredByOrbit).toBe(false);
  });
});
