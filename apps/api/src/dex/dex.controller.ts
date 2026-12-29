import { Body, CanActivate, Controller, createParamDecorator, Delete, ExecutionContext, Get, HttpCode, Injectable, Module, Param, ParseUUIDPipe, Patch, Post, Res, UseGuards } from '@nestjs/common';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { z } from 'zod';
import { BillingModule } from '../billing/billing.service';
import { CurrentTenant, CurrentUser, Public, Roles, TenantGuard } from '../auth/guards';
import type { AuthUser, Tenant } from '../auth/types';
import { ZodPipe } from '../common/zod.pipe';
import { DexBilling } from './dex.billing';
import { DexService, type Laptop } from './dex.service';

const Code = z.string().transform((s) => s.toUpperCase().replace(/[^A-Z0-9]/g, '')).pipe(z.string().regex(/^[A-Z]{3}\d{3}$/));
const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const Dow = z.number().int().min(0).max(6);
const Msg = z.object({ text: z.string().trim().min(1).max(2000) });
const Answer = z.object({ askId: z.string().max(100), ok: z.boolean(), text: z.string().trim().min(1).max(2000).optional() });
const Act = z.object({ do: z.enum(['pause', 'resume', 'stop', 'wait', 'cancel']) });
const Settings = z.object({ email: z.boolean(), files: z.boolean(), browser: z.boolean(), other: z.boolean(), awake: z.boolean(), sites: z.array(z.string().min(1).max(200)).max(50) }).partial().strict();
const Repeat = z.object({ jobId: z.string().uuid(), dow: Dow, time: Time });
const RepeatPatch = z.object({ enabled: z.boolean(), dow: Dow, time: Time }).partial().strict();
const Connect = z.object({ code: Code, allow: z.boolean() });

/** Dex on the owner's phone. */
@UseGuards(TenantGuard)
@Roles('owner', 'manager')
@Controller('dex')
export class DexController {
  constructor(private readonly dex: DexService, private readonly billing: DexBilling) {}

  @Get() overview(@CurrentTenant() t: Tenant, @CurrentUser() u: AuthUser) { return this.dex.overview(t, u); }
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('messages') message(@CurrentTenant() t: Tenant, @CurrentUser() u: AuthUser, @Body(new ZodPipe(Msg)) b: z.infer<typeof Msg>) { return this.dex.message(t, u, b.text); }
  @Post('jobs/:id/answer') answer(@CurrentTenant() t: Tenant, @CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(Answer)) b: z.infer<typeof Answer>) { return this.dex.answer(t, u, id, b.askId, b.ok, b.text); }
  @Post('jobs/:id/act') act(@CurrentTenant() t: Tenant, @CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(Act)) b: z.infer<typeof Act>) { return this.dex.act(t, u, id, b.do); }
  @Post('jobs/:id/undo') undo(@CurrentTenant() t: Tenant, @CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.dex.undo(t, u, id); }
  @SkipThrottle()
  @Get('jobs/:id/shot')
  async shot(@CurrentTenant() t: Tenant, @CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const f = await this.dex.picture(t, u, id, 'shot');
    res.setHeader('content-type', 'image/jpeg');
    res.setHeader('cache-control', 'private, no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    res.send(f.data);
  }
  @Get('jobs/:id/file')
  async file(@CurrentTenant() t: Tenant, @CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const f = await this.dex.picture(t, u, id, 'file');
    res.setHeader('content-type', 'application/octet-stream');
    res.setHeader('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`);
    res.setHeader('cache-control', 'private, no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    res.send(f.data);
  }

  @Post('repeats') repeat(@CurrentTenant() t: Tenant, @CurrentUser() u: AuthUser, @Body(new ZodPipe(Repeat)) b: z.infer<typeof Repeat>) { return this.dex.repeat(t, u, b); }
  @Patch('repeats/:id') changeRepeat(@CurrentTenant() t: Tenant, @CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(RepeatPatch)) b: z.infer<typeof RepeatPatch>) { return this.dex.changeRepeat(t, u, id, b); }
  @Delete('repeats/:id') removeRepeat(@CurrentTenant() t: Tenant, @CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.dex.changeRepeat(t, u, id, null); }

  @Patch('laptop') settings(@CurrentTenant() t: Tenant, @CurrentUser() u: AuthUser, @Body(new ZodPipe(Settings)) b: z.infer<typeof Settings>) { return this.dex.settings(t, u, b); }
  @Delete('laptop') disconnect(@CurrentTenant() t: Tenant, @CurrentUser() u: AuthUser) { return this.dex.disconnect(t, u); }
  // A code is short, so guessing is slow.
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('laptop/peek') peek(@Body(new ZodPipe(z.object({ code: Code }))) b: { code: string }) { return this.dex.peek(b.code); }
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('laptop/connect') connect(@CurrentTenant() t: Tenant, @CurrentUser() u: AuthUser, @Body(new ZodPipe(Connect)) b: z.infer<typeof Connect>) { return this.dex.connect(t, u, b.code, b.allow); }

  @Roles('owner') @Post('plan') plan(@CurrentTenant() t: Tenant) { return this.billing.start(t); }
  @Roles('owner') @Post('plan/verify') verify(@CurrentTenant() t: Tenant, @Body() b: unknown) { return this.billing.verify(t, b); }
  @Roles('owner') @Post('plan/test-pay') testPay(@CurrentTenant() t: Tenant, @Body() b: unknown) { return this.billing.testPay(t, b); }
  @Roles('owner') @Post('plan/cancel') cancel(@CurrentTenant() t: Tenant) { return this.billing.cancel(t); }
}

const PairStart = z.object({ name: z.string().trim().min(1).max(60), os: z.enum(['windows', 'mac', 'linux']), machine: z.string().min(16).max(200) });
const PairPoll = z.object({ code: Code, secret: z.string().min(20).max(100) });
const State = z.object({ folder: z.string().trim().min(1).max(120).optional(), accept: z.boolean().optional() });
const LaptopAct = z.object({ do: z.enum(['pause', 'resume', 'stop', 'signed_in', 'skip_sign_in']) });
const Part = z.number().min(0).max(1);
const Step = z.object({
  seq: z.number().int().min(0), types: z.boolean().optional(), lost: z.boolean().optional(), open: z.string().max(253).regex(/^[a-z0-9.-]+$/i).optional(), shot: z.string().max(2_500_000).optional(), pointer: z.object({ x: Part, y: Part }).optional(),
  claude: z.object({ state: z.enum(['ready', 'missing', 'signed_out']), have: z.number().int().min(0) }).optional(),
  answer: z.object({ turn: z.number().int().min(1), text: z.string().max(60_000).optional(), error: z.enum(['limit', 'missing', 'signed_out', 'failed']).optional() }).optional(),
  results: z.array(z.object({ id: z.string().max(100), text: z.string().max(30_000).optional(), image: z.string().max(2_500_000).optional(), error: z.boolean().optional(), file: z.object({ name: z.string().min(1).max(200), data: z.string().max(4_800_000) }).optional() })).max(60).optional(),
});

@Injectable()
class LaptopGuard implements CanActivate {
  constructor(private readonly dex: DexService) {}
  async canActivate(c: ExecutionContext) {
    const r = c.switchToHttp().getRequest();
    r.laptop = await this.dex.auth(String(r.headers.authorization ?? '').replace(/^Laptop /, ''));
    return true;
  }
}
const FromLaptop = createParamDecorator((_: unknown, c: ExecutionContext) => c.switchToHttp().getRequest().laptop as Laptop);

/** The laptop before it is connected. */
@Public()
@Controller('dex/pair')
export class DexPairController {
  constructor(private readonly dex: DexService) {}
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('start') @HttpCode(200) start(@Body(new ZodPipe(PairStart)) b: z.infer<typeof PairStart>) { return this.dex.pairStart(b); }
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('poll') @HttpCode(200) poll(@Body(new ZodPipe(PairPoll)) b: z.infer<typeof PairPoll>) { return this.dex.pairPoll(b.code, b.secret); }
}

/** The laptop app, with its own key. It can only report on its own jobs. */
@Public()
@SkipThrottle()
@UseGuards(LaptopGuard)
@Controller('dex/app')
export class DexLaptopController {
  constructor(private readonly dex: DexService) {}
  @Post('state') @HttpCode(200) state(@FromLaptop() l: Laptop, @Body(new ZodPipe(State)) b: z.infer<typeof State>) { return this.dex.state(l, b); }
  @Post('bye') @HttpCode(200) bye(@FromLaptop() l: Laptop, @Body(new ZodPipe(z.object({ forget: z.boolean().optional() }))) b: { forget?: boolean }) { return this.dex.bye(l, !!b.forget); }
  @Post('jobs/:id/act') @HttpCode(200) act(@FromLaptop() l: Laptop, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(LaptopAct)) b: z.infer<typeof LaptopAct>) { return this.dex.laptopAct(l, id, b.do); }
  @Post('jobs/:id/step') @HttpCode(200) step(@FromLaptop() l: Laptop, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(Step)) b: z.infer<typeof Step>) { return this.dex.step(l, id, b); }
}

@Module({ imports: [BillingModule], controllers: [DexController, DexPairController, DexLaptopController], providers: [DexService, DexBilling, LaptopGuard] })
export class DexModule {}
