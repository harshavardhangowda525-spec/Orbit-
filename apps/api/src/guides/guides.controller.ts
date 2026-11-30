import { Body, Controller, Get, Module, Patch, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { DbService } from '../db/db.service';
import { CurrentTenant, TenantGuard } from '../auth/guards';
import type { Tenant } from '../auth/types';
import { ZodPipe } from '../common/zod.pipe';

export const GUIDE_KEYS = ['reply', 'book', 'bill', 'teach', 'undo', 'team', 'alerts', 'qr'] as const;

const Patch_ = z.object({
  videoSeen: z.boolean().optional(),
  tourDone: z.boolean().optional(),
  welcomeDismissed: z.boolean().optional(),
  guide: z.enum(GUIDE_KEYS).optional(),
  /** Start the guides over (all unticked). */
  resetGuides: z.boolean().optional(),
});

/**
 * Welcome video, the guided tour and the one-minute guides: what each person has
 * already seen, so the welcome shows once and the guides tick off as they go.
 */
@UseGuards(TenantGuard)
@Controller('guides')
export class GuidesController {
  constructor(private readonly db: DbService) {}

  @Get()
  async get(@CurrentTenant() t: Tenant) {
    const [g, video] = await Promise.all([
      this.db.withTenant(t.businessId, (tx) => tx.one(`SELECT guides FROM users WHERE id = $1`, [t.userId])),
      this.db.adminTx((tx) => tx.one(`SELECT value FROM platform_settings WHERE key = 'welcome.video'`)),
    ]);
    const v = video?.value ?? null;
    const url = typeof v?.url === 'string' ? v.url : process.env.WELCOME_VIDEO_URL || null;
    return {
      state: { videoSeen: false, tourDone: false, welcomeDismissed: false, done: [] as string[], ...(g?.guides ?? {}) },
      video: url ? { url, poster: typeof v?.poster === 'string' ? v.poster : null, byLanguage: v?.byLanguage ?? {} } : null,
      guides: GUIDE_KEYS,
    };
  }

  @Patch()
  async patch(@CurrentTenant() t: Tenant, @Body(new ZodPipe(Patch_)) b: z.infer<typeof Patch_>) {
    return this.db.withTenant(t.businessId, async (tx) => {
      const cur = (await tx.one(`SELECT guides FROM users WHERE id = $1`, [t.userId]))?.guides ?? {};
      const next = {
        ...cur,
        ...(b.videoSeen !== undefined ? { videoSeen: b.videoSeen } : {}),
        ...(b.tourDone !== undefined ? { tourDone: b.tourDone } : {}),
        ...(b.welcomeDismissed !== undefined ? { welcomeDismissed: b.welcomeDismissed } : {}),
        done: b.resetGuides ? [] : b.guide ? [...new Set([...(cur.done ?? []), b.guide])] : cur.done ?? [],
      };
      await tx.q(`UPDATE users SET guides = $2 WHERE id = $1`, [t.userId, JSON.stringify(next)]);
      return { state: next };
    }, t.userId);
  }
}

@Module({ controllers: [GuidesController] })
export class GuidesModule {}
