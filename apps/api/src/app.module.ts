import { Controller, Get, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { DbModule } from './db/db.module';
import { AuditModule } from './audit/audit.service';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard, Public } from './auth/guards';
import { TemplatesModule } from './templates/templates.service';
import { OnboardingModule } from './onboarding/onboarding.module';
import { BridgeModule } from './bridge/bridge.module';
import { PublicModule } from './public/public.controller';
import { RecordsModule } from './records/records.controller';
import { AdminModule } from './admin/admin.controller';
import { RealtimeModule } from './realtime/realtime.service';
import { JobsModule } from './jobs/jobs.service';
import { ChannelsModule } from './channels/channels.service';
import { BookingsModule } from './bookings/bookings.module';
import { AiModule } from './ai/ai.module';
import { KnowledgeModule } from './knowledge/knowledge.service';
import { BriefingModule } from './briefing/briefing.service';
import { PowersModule } from './powers/powers.service';
import { MetaChannelsModule } from './channels/meta.service';
import { EmailSmsModule } from './channels/email-sms.service';
import { OutlookCalendarModule } from './channels/outlook-calendar.service';
import { SheetsModule } from './powers/sheets.service';
import { ReviewsModule } from './powers/reviews.service';
import { DexModule } from './dex/dex.controller';
import { MuseModule } from './muse/muse.controller';
import { LedgerModule } from './ledger/ledger.service';
import { ZohoModule } from './ledger/zoho.service';
import { BillingModule } from './billing/billing.service';
import { VoiceModule } from './voice/voice.module';
import { AdminCoreModule } from './admin/admin-core.module';
import { TrustModule } from './trust/trust.controller';
import { FilesModule } from './files/files.service';
import { SnapModule } from './snap/snap.controller';
import { ShopModule } from './shop/shop.controller';
import { KhataModule } from './khata/khata.controller';
import { TeachModule } from './teach/teach.controller';
import { TranscribeModule } from './voice/transcribe.service';
import { PushModule } from './push/push.service';
import { TeamModule } from './team/team.service';
import { GrowthModule } from './growth/growth.service';
import { GuidesModule } from './guides/guides.controller';
import { ExperienceModule } from './experience/experience.controller';
import { AccountModule } from './account/account.service';
import { LinkModule } from './link/link.controller';

@Controller()
class HealthController {
  @Public()
  @Get('health')
  health() {
    return { ok: true };
  }
}

@Module({
  imports: [
    ThrottlerModule.forRoot({ throttlers: [{ name: 'default', ttl: 60_000, limit: 300 }], skipIf: () => process.env.THROTTLE_DISABLED === 'true' }),
    DbModule,
    RealtimeModule,
    JobsModule,
    ChannelsModule,
    TrustModule,
    FilesModule,
    SnapModule,
    ShopModule,
    KhataModule,
    TeachModule,
    TranscribeModule,
    PushModule,
    TeamModule,
    GrowthModule,
    GuidesModule,
    ExperienceModule,
    BookingsModule,
    KnowledgeModule,
    AiModule,
    BriefingModule,
    PowersModule,
    // Before MetaChannelsModule: its /channels/:type/connect would otherwise catch sms/outlook.
    EmailSmsModule,
    OutlookCalendarModule,
    SheetsModule,
    ReviewsModule,
    MetaChannelsModule,
    MuseModule, DexModule,
    LedgerModule,
    ZohoModule,
    BillingModule,
    AccountModule,
    VoiceModule,
    AdminCoreModule,
    AuditModule,
    AuthModule,
    TemplatesModule,
    OnboardingModule,
    BridgeModule,
    LinkModule,
    PublicModule,
    RecordsModule,
    AdminModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useExisting: JwtAuthGuard },
  ],
})
export class AppModule {}
