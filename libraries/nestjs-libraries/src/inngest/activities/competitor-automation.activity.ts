import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { CompetitorsService, type SourceSyncCommand } from '@postmill-ai/nestjs-libraries/database/prisma/competitors/competitors.service';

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

  async syncSource(organizationId: string, sourceId: string, command: SourceSyncCommand) {
    try {
      return await this._competitorsService.syncSource(organizationId, sourceId, command);
    } catch (error) {
      if (command.schedule && (
        error instanceof ConflictException ||
        error instanceof ForbiddenException ||
        error instanceof NotFoundException
      )) {
        return { status: 'skipped', warning: error.message };
      }
      throw error;
    }
  }
}
