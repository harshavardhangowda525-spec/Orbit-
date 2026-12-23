import { Body, Controller, Delete, Get, Module, Param, ParseUUIDPipe, Patch, Post, Query, Res, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentTenant, Public, Roles, TenantGuard } from '../auth/guards';
import type { Tenant } from '../auth/types';
import { ZodPipe } from '../common/zod.pipe';
import { badRequest } from '../common/errors';
import { AiModule } from '../ai/ai.module';
import { BookingsModule } from '../bookings/bookings.module';
import { MetaChannelsModule } from '../channels/meta.service';
import { PowersModule } from '../powers/powers.service';
import { MuseService, PLACES, type Place } from './muse.service';

const MB = 1024 * 1024;
const Change = z.object({
  photoId: z.string().uuid().nullable().optional(),
  tone: z.string().max(10).optional(),
  text: z.string().trim().min(1).max(1800).optional(),
  headline: z.string().trim().min(1).max(60).optional(),
  targets: z.array(z.enum(PLACES as [Place, ...Place[]])).max(3).optional(),
});
const Suggest = z.object({ serviceId: z.string().uuid(), yes: z.boolean() });
const Hex = z.string().regex(/^#[0-9a-f]{6}$/i);
const Tints = z.array(z.object({ bg: Hex, ink: Hex, full: z.boolean() }).nullable()).max(5);

/** Muse: the week's posts, the owner's photos and what the posts brought in. Owners and managers. */
@UseGuards(TenantGuard)
@Roles('owner', 'manager')
@Controller('muse')
export class MuseController {
  constructor(private readonly muse: MuseService) {}

  @Get() overview(@CurrentTenant() t: Tenant) { return this.muse.overview(t); }

  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @Post('plan')
  plan(@CurrentTenant() t: Tenant) { return this.muse.plan(t.businessId, { force: true }); }

  @Get('photos') photos(@CurrentTenant() t: Tenant) { return this.muse.photos(t); }

  @Post('photos')
  @UseInterceptors(FilesInterceptor('files', 5, { limits: { fileSize: 10 * MB, files: 5 } }))
  upload(@CurrentTenant() t: Tenant, @UploadedFiles() up: any[], @Query('ask') ask?: string, @Query('tints') tints?: string) {
    if (!up?.length) throw badRequest('no_file', 'Please choose a photo.');
    let parsed: z.infer<typeof Tints> = [];
    try { parsed = Tints.parse(JSON.parse(tints ?? '[]')); } catch { /* colours are only a nicety */ }
    return this.muse.upload(t, up.map((u) => ({ mime: u.mimetype, data: u.buffer })), ask, parsed);
  }

  @Delete('photos/:id') remove(@CurrentTenant() t: Tenant, @Param('id', ParseUUIDPipe) id: string) { return this.muse.removePhoto(t, id); }

  @Get('results') results(@CurrentTenant() t: Tenant) { return this.muse.results(t); }

  @Post('suggestion')
  suggestion(@CurrentTenant() t: Tenant, @Body(new ZodPipe(Suggest)) b: z.infer<typeof Suggest>) { return this.muse.suggestion(t, b.serviceId, b.yes); }

  @Get('posts/:id') get(@CurrentTenant() t: Tenant, @Param('id', ParseUUIDPipe) id: string) { return this.muse.get(t, id); }

  @Patch('posts/:id')
  change(@CurrentTenant() t: Tenant, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(Change)) b: z.infer<typeof Change>) { return this.muse.change(t, id, b); }

  @Post('posts/:id/approve')
  @UseInterceptors(FilesInterceptor('files', 1, { limits: { fileSize: 4 * MB, files: 1 } }))
  approve(@CurrentTenant() t: Tenant, @Param('id', ParseUUIDPipe) id: string, @UploadedFiles() up: any[]) {
    return this.muse.approve(t, id, { mime: 'image/jpeg', data: up?.[0]?.buffer });
  }

  @Post('posts/:id/skip') skip(@CurrentTenant() t: Tenant, @Param('id', ParseUUIDPipe) id: string) { return this.muse.skip(t, id); }
  @Post('posts/:id/undo') undo(@CurrentTenant() t: Tenant, @Param('id', ParseUUIDPipe) id: string) { return this.muse.undo(t, id); }
  @Post('posts/:id/shared') shared(@CurrentTenant() t: Tenant, @Param('id', ParseUUIDPipe) id: string) { return this.muse.shared(t, id); }
  @Post('posts/:id/retry') retry(@CurrentTenant() t: Tenant, @Param('id', ParseUUIDPipe) id: string) { return this.muse.retry(t, id); }
}

/** The approved picture, at an address only the post's own signature opens. */
@Controller('public/muse')
export class MusePictureController {
  constructor(private readonly muse: MuseService) {}

  @Public()
  @Get(':business/:post/:sig')
  async picture(@Param('business', ParseUUIDPipe) business: string, @Param('post', ParseUUIDPipe) post: string, @Param('sig') sig: string, @Res() res: Response) {
    const f = await this.muse.picture(business, post, sig.replace(/\.jpg$/, ''));
    res.setHeader('content-type', f.mime);
    res.setHeader('cache-control', 'public, max-age=3600');
    res.setHeader('x-content-type-options', 'nosniff');
    res.send(f.data);
  }
}

@Module({ imports: [AiModule, BookingsModule, MetaChannelsModule, PowersModule], controllers: [MuseController, MusePictureController], providers: [MuseService], exports: [MuseService] })
export class MuseModule {}
