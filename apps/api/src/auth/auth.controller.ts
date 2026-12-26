import { Body, Controller, Get, Headers, Inject, Patch, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { SUPPORTED_LANGUAGE_CODES } from '@orbit/shared';
import { ZodPipe } from '../common/zod.pipe';
import { auth } from '../config';
import { AppError, forbidden, notFound } from '../common/errors';

const hosted = () => auth.provider === 'workos';
const hostedOnly = () => {
  if (!hosted()) throw new AppError(503, 'auth_not_configured', 'This way to sign in is not set up here. Please use your email.');
};
import { AuthService } from './auth.service';
import { ClientIp, CurrentUser, Public } from './guards';
import type { AuthUser } from './types';

const Credentials = z.object({ email: z.string().min(1).max(254), password: z.string().min(1).max(200) });
const StartBody = z.object({
  provider: z.enum(['google', 'microsoft', 'apple']),
  state: z.string().regex(/^[A-Za-z0-9_-]{20,128}$/),
  challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});
const FinishBody = z.object({ code: z.string().min(1).max(1000), verifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/) });
const VerifyBody = z.object({ pending: z.string().min(1).max(2000), code: z.string().trim().regex(/^\d{6}$/) });
const ForgotBody = z.object({ email: z.string().min(1).max(254) });
const ResetBody = z.object({ token: z.string().min(1).max(1000), password: z.string().min(1).max(200) });
const GoogleBody = z.object({ idToken: z.string().min(10) });
const TermsBody = z.object({
  version: z.string().min(1).max(20),
  customerConsent: z.literal(true),
  aiAcknowledged: z.literal(true),
  marketing: z.boolean().default(false),
});
const MePatch = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  language: z.string().refine((l) => SUPPORTED_LANGUAGE_CODES.includes(l)).optional(),
});

@Controller('auth')
export class AuthController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('signup')
  signUp(@Body(new ZodPipe(Credentials)) body: z.infer<typeof Credentials>, @ClientIp() ip: string, @Headers('user-agent') userAgent?: string) {
    if (hosted()) return this.auth.hostedSignUp(body.email, body.password, { ip, userAgent });
    return this.auth.signUp(body.email, body.password, ip);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('login')
  logIn(@Body(new ZodPipe(Credentials)) body: z.infer<typeof Credentials>, @ClientIp() ip: string, @Headers('user-agent') userAgent?: string) {
    if (hosted()) return this.auth.hostedLogIn(body.email, body.password, { ip, userAgent });
    return this.auth.logIn(body.email, body.password, ip);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('google')
  google(@Body(new ZodPipe(GoogleBody)) body: z.infer<typeof GoogleBody>, @ClientIp() ip: string) {
    if (hosted()) throw notFound('Sign-in is handled by the Orbit app.');
    return this.auth.signInWithGoogle(body.idToken, ip);
  }

  /** Google, Microsoft or Apple: the address to send the browser to. It comes back to /login with a code. */
  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('social/start')
  socialStart(@Body(new ZodPipe(StartBody)) b: z.infer<typeof StartBody>) {
    hostedOnly();
    return this.auth.socialUrl(b.provider, b.state, b.challenge);
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('social/finish')
  socialFinish(@Body(new ZodPipe(FinishBody)) b: z.infer<typeof FinishBody>, @ClientIp() ip: string, @Headers('user-agent') userAgent?: string) {
    hostedOnly();
    return this.auth.socialFinish(b.code, b.verifier, { ip, userAgent });
  }

  /** The 6-digit code emailed to prove the address. */
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('verify-email')
  verifyEmail(@Body(new ZodPipe(VerifyBody)) b: z.infer<typeof VerifyBody>, @ClientIp() ip: string, @Headers('user-agent') userAgent?: string) {
    hostedOnly();
    return this.auth.verifyEmail(b.pending, b.code, { ip, userAgent });
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('forgot')
  forgot(@Body(new ZodPipe(ForgotBody)) b: z.infer<typeof ForgotBody>) {
    hostedOnly();
    return this.auth.forgot(b.email);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('reset')
  reset(@Body(new ZodPipe(ResetBody)) b: z.infer<typeof ResetBody>, @ClientIp() ip: string, @Headers('user-agent') userAgent?: string) {
    hostedOnly();
    return this.auth.resetPassword(b.token, b.password, { ip, userAgent });
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id).then((r) => ({ ...r, impersonation: user.impersonation ?? null }));
  }

  /** The owner agreed to the current Terms on the consent screen. Not allowed while an admin is impersonating. */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('terms')
  acceptTerms(@CurrentUser() user: AuthUser, @Body(new ZodPipe(TermsBody)) body: z.infer<typeof TermsBody>, @ClientIp() ip: string, @Headers('user-agent') ua?: string) {
    if (user.impersonation) throw forbidden('Only the owner can agree to the Terms.');
    return this.auth.acceptTerms(user.id, { ...body, ip, userAgent: ua });
  }

  @Patch('me')
  updateMe(@CurrentUser() user: AuthUser, @Body(new ZodPipe(MePatch)) body: z.infer<typeof MePatch>) {
    return this.auth.updateMe(user.id, body);
  }
}
