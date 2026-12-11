import { Injectable } from '@nestjs/common';
import { CompetitorsService } from '@postmill-ai/nestjs-libraries/database/prisma/competitors/competitors.service';

@Injectable()
export class CompetitorAutomationActivity {
  constructor(private _competitorsService: CompetitorsService) {}

  getDueRules(minute: Date) {
    return this._competitorsService.getDueAutomationRules(minute);
  }

  runRule(organizationId: string, ruleId: string, scheduledAt: string | null) {
    return this._competitorsService.runAutomationRule(organizationId, ruleId, scheduledAt);
  }

  getDueAutoSyncSources() {
    return this._competitorsService.getDueAutoSyncSources();
  }

  syncSource(organizationId: string, sourceId: string) {
    return this._competitorsService.syncSource(organizationId, sourceId);
  }
}
