import { Injectable } from '@nestjs/common';
import { CompetitorsService } from '@postmill-ai/nestjs-libraries/database/prisma/competitors/competitors.service';

@Injectable()
export class CompetitorAutomationActivity {
  constructor(private _competitorsService: CompetitorsService) {}

  getActiveRules() {
    return this._competitorsService.getAllActiveAutomationRules();
  }

  runRule(organizationId: string, ruleId: string) {
    return this._competitorsService.runAutomationRule(organizationId, ruleId);
  }

  getDueAutoSyncSources() {
    return this._competitorsService.getDueAutoSyncSources();
  }

  syncSource(organizationId: string, sourceId: string) {
    return this._competitorsService.syncSource(organizationId, sourceId);
  }
}
