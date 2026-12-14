import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { ApiExcludeEndpoint, ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@postmill-ai/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@postmill-ai/nestjs-libraries/user/user.from.request';
import { OrgRbacGuard } from '@postmill-ai/backend/services/auth/rbac/org-rbac.guard';
import { RequirePermission } from '@postmill-ai/backend/services/auth/rbac/require-permission.decorator';
import { CompetitorsService } from '@postmill-ai/nestjs-libraries/database/prisma/competitors/competitors.service';
import {
  AnalyzeBatchCompetitorItemsDto,
  AnalyzeCompetitorItemDto,
  BrowserClipDto,
  BulkImportCompetitorItemsDto,
  CreateAutomationRuleDto,
  CreateClipperKeyDto,
  CreateCompetitorSourceDto,
  CreateResearchInsightDto,
  GenerateDraftFromCompetitorDto,
  ManualImportItemDto,
  QueryCompetitorItemsDto,
  RESEARCH_INSIGHT_KINDS,
  ResearchInsightKind,
  UpdateAutomationRuleDto,
  UpdateCompetitorItemStatusDto,
  UpdateCompetitorSourceAuthorizationDto,
  UpdateCompetitorSourceDto,
  VerifyResearchInsightDto,
} from '@postmill-ai/nestjs-libraries/dtos/competitors/competitors.dto';

@ApiTags('Competitors')
@Controller('/competitors')
@UseGuards(OrgRbacGuard)
export class CompetitorsController {
  constructor(private _competitorsService: CompetitorsService) {}

  @Get('/adapters')
  @RequirePermission('posts', 'read')
  getAdapters() {
    return { adapters: this._competitorsService.getAdapterCapabilities() };
  }

  @Get('/history')
  @RequirePermission('posts', 'read')
  listHistory(
    @GetOrgFromRequest() org: Organization,
    @Query('kind') kind?: string,
    @Query('limit') limit?: string,
  ) {
    return this._competitorsService.listExecutionHistory(
      org.id,
      kind,
      limit ? Number(limit) : 50,
    );
  }

  @Post('/clipper-keys')
  @RequirePermission('posts', 'create')
  createClipperKey(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: CreateClipperKeyDto,
  ) {
    return this._competitorsService.createClipperKey(
      user.id,
      org.id,
      body.name,
      body.expiresAt,
    );
  }

  // --- Sources ---

  @Get('/sources')
  @RequirePermission('posts', 'read')
  listSources(@GetOrgFromRequest() org: Organization) {
    return this._competitorsService.listSources(org.id);
  }

  @Post('/sources')
  @RequirePermission('posts', 'create')
  createSource(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: CreateCompetitorSourceDto,
  ) {
    return this._competitorsService.createSource(org.id, body, user.id);
  }

  @Put('/sources/:id')
  @RequirePermission('posts', 'update')
  updateSource(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: UpdateCompetitorSourceDto,
  ) {
    return this._competitorsService.updateSource(org.id, id, body, user.id);
  }

  @Post('/sources/:id/revoke-credentials')
  @RequirePermission('posts', 'manage')
  revokeCredentials(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
  ) {
    return this._competitorsService.revokeSourceCredentials(
      org.id,
      id,
      user.id,
    );
  }

  @Put('/sources/:id/authorization')
  @RequirePermission('posts', 'manage')
  setSourceAuthorization(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: UpdateCompetitorSourceAuthorizationDto,
  ) {
    return this._competitorsService.setSourceAuthorization(
      org.id,
      id,
      body,
      user.id,
    );
  }

  @Post('/sources/:id/sync')
  @RequirePermission('posts', 'create')
  syncSource(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Req() request?: Request,
  ) {
    const key = request?.headers['x-idempotency-key'];
    if (key !== undefined && (typeof key !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(key))) {
      throw new BadRequestException('Invalid X-Idempotency-Key for source sync.');
    }
    return this._competitorsService.syncSource(org.id, id, key ? { key: 'manual:' + key } : undefined);
  }

  @Post('/sources/:id/verify')
  @RequirePermission('posts', 'manage')
  verifySource(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
  ) {
    return this._competitorsService.verifySource(org.id, id);
  }

  @Delete('/sources/:id')
  @RequirePermission('posts', 'delete')
  deleteSource(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
  ) {
    return this._competitorsService.deleteSource(org.id, id);
  }

  // --- Content Ingestion & Discovery ---

  @Get('/items')
  @RequirePermission('posts', 'read')
  listItems(
    @GetOrgFromRequest() org: Organization,
    @Query() query: QueryCompetitorItemsDto,
  ) {
    return this._competitorsService.listItems(org.id, query);
  }

  @Get('/items/:id')
  @RequirePermission('posts', 'read')
  getItem(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
  ) {
    return this._competitorsService.getItemById(org.id, id);
  }

  @Post('/import')
  @RequirePermission('posts', 'create')
  importSingle(
    @GetOrgFromRequest() org: Organization,
    @Body() body: ManualImportItemDto,
  ) {
    return this._competitorsService.ingestManualItem(org.id, body);
  }

  @Post('/import/bulk')
  @RequirePermission('posts', 'create')
  importBulk(
    @GetOrgFromRequest() org: Organization,
    @Body() body: BulkImportCompetitorItemsDto,
  ) {
    return this._competitorsService.ingestBulkManual(org.id, body);
  }

  @Post('/clip')
  @RequirePermission('posts', 'create')
  clipFromBrowser(
    @GetOrgFromRequest() org: Organization,
    @Body() body: BrowserClipDto,
  ) {
    return this._competitorsService.ingestBrowserClip(org.id, body);
  }

  @Put('/items/:id/status')
  @RequirePermission('posts', 'update')
  updateItemStatus(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Body() body: UpdateCompetitorItemStatusDto,
  ) {
    return this._competitorsService.updateItemStatus(org.id, id, body.status);
  }

  // --- AI Analysis & Competitor-to-Draft ---

  @Post('/items/:id/analyze')
  @RequirePermission('posts', 'create')
  analyzeItem(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: AnalyzeCompetitorItemDto,
  ) {
    return this._competitorsService.analyzeItem(org.id, id, body, user.id);
  }

  @Post('/items/analyze-batch')
  @RequirePermission('posts', 'create')
  analyzeBatch(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: AnalyzeBatchCompetitorItemsDto,
  ) {
    return this._competitorsService.analyzeBatch(
      org.id,
      body.itemIds,
      { brandId: body.brandId, language: body.language },
      user.id,
    );
  }

  @Post('/items/:id/generate-draft')
  @RequirePermission('posts', 'create')
  generateDraft(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: GenerateDraftFromCompetitorDto,
  ) {
    return this._competitorsService.generateDraftFromItem(
      org.id,
      id,
      body,
      user.id,
    );
  }

  // --- Recurring Automation Rules ---

  @Get('/automation-rules')
  @RequirePermission('autopost', 'read')
  listRules(@GetOrgFromRequest() org: Organization) {
    return this._competitorsService.listAutomationRules(org.id);
  }

  @Post('/automation-rules')
  @RequirePermission('autopost', 'create')
  createRule(
    @GetOrgFromRequest() org: Organization,
    @Body() body: CreateAutomationRuleDto,
  ) {
    return this._competitorsService.createAutomationRule(org.id, body);
  }

  @Put('/automation-rules/:id')
  @RequirePermission('autopost', 'update')
  updateRule(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Body() body: UpdateAutomationRuleDto,
  ) {
    return this._competitorsService.updateAutomationRule(org.id, id, body);
  }

  @Delete('/automation-rules/:id')
  @RequirePermission('autopost', 'delete')
  deleteRule(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
  ) {
    return this._competitorsService.deleteAutomationRule(org.id, id);
  }

  @Post('/automation-rules/:id/run')
  @RequirePermission('autopost', 'create')
  runRuleNow(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
  ) {
    return this._competitorsService.runAutomationRule(org.id, id);
  }

  // --- Research Insights ---

  @Get('/insights')
  @ApiExcludeEndpoint()
  @RequirePermission('posts', 'read')
  listInsights(
    @GetOrgFromRequest() org: Organization,
    @Query('kind') kind?: string,
  ) {
    const safeKind =
      kind && (RESEARCH_INSIGHT_KINDS as readonly string[]).includes(kind)
        ? (kind as ResearchInsightKind)
        : undefined;
    return this._competitorsService.listInsights(org.id, safeKind);
  }

  @Post('/insights')
  @ApiExcludeEndpoint()
  @RequirePermission('posts', 'create')
  createInsight(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: CreateResearchInsightDto,
  ) {
    return this._competitorsService.createInsight(org.id, body, user.id);
  }

  @Post('/insights/:id/verify')
  @ApiExcludeEndpoint()
  @RequirePermission('posts', 'update')
  verifyInsight(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: VerifyResearchInsightDto,
  ) {
    return this._competitorsService.verifyInsight(org.id, id, body, user.id);
  }

  @Delete('/insights/:id')
  @ApiExcludeEndpoint()
  @RequirePermission('posts', 'delete')
  deleteInsight(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
  ) {
    return this._competitorsService.deleteInsight(org.id, id);
  }
}
