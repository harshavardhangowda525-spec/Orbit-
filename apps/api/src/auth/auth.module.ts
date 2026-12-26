import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { config } from '../config';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { GOOGLE_VERIFIER, GoogleIdTokenVerifier } from './google';
import { AdminGuard, JwtAuthGuard, TenantGuard } from './guards';
import { WorkosService } from './workos';

@Global()
@Module({
  imports: [JwtModule.register({ global: true, secret: config.jwtSecret, signOptions: { issuer: 'orbit' }, verifyOptions: { issuer: 'orbit' } })],
  controllers: [AuthController],
  providers: [
    AuthService,
    TenantGuard,
    AdminGuard,
    JwtAuthGuard,
    WorkosService,
    { provide: GOOGLE_VERIFIER, useClass: GoogleIdTokenVerifier },
  ],
  exports: [AuthService, TenantGuard, AdminGuard, JwtAuthGuard, WorkosService],
})
export class AuthModule {}
