import { Module } from '@nestjs/common';
import { PlacesService } from './places.service';
import { OnboardingController } from './onboarding.controller';
import { OnboardingService } from './onboarding.service';
import { ImportService } from './import.service';

@Module({ controllers: [OnboardingController], providers: [OnboardingService, ImportService, PlacesService], exports: [OnboardingService] })
export class OnboardingModule {}
