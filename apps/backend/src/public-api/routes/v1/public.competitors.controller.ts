import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@postmill-ai/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@postmill-ai/nestjs-libraries/user/user.from.request';
import { CompetitorsService } from '@postmill-ai/nestjs-libraries/database/prisma/competitors/competitors.service';
import {
  BrowserClipDto,
  BulkImportCompetitorItemsDto,
  CreateCompetitorSourceDto,
} from '@postmill-ai/nestjs-libraries/dtos/competitors/competitors.dto';

/**
 * Public API v1 endpoints authenticated via Postmill's native API keys
 * (`PublicAuthMiddleware`), including minimal-privilege `competitors:clip` keys.
 * Powers the native Postmill Chrome extension clipper without exposing general
 * publishing, approval, or administrative permissions.
 */
@ApiTags('Public Competitors')
@Controller('/public/v1/competitors')
export class PublicCompetitorsController {
  constructor(private _competitorsService: CompetitorsService) {}

  @Get('/adapters')
  getAdapters() {
    return { adapters: this._competitorsService.getAdapterCapabilities() };
  }

  @Get('/sources')
  listSources(@GetOrgFromRequest() org: Organization) {
    return this._competitorsService.listSources(org.id);
  }

  @Post('/sources')
  createSource(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: CreateCompetitorSourceDto,
  ) {
    return this._competitorsService.createSource(org.id, body, user?.id);
  }

  @Get('/history')
  listHistory(
    @GetOrgFromRequest() org: Organization,
    @Query('limit') limit?: string,
  ) {
    return this._competitorsService.listExecutionHistory(
      org.id,
      'BROWSER_CLIP',
      limit ? Number(limit) : 20,
    );
  }

  @Post('/clip')
  clip(
    @GetOrgFromRequest() org: Organization,
    @Body() body: BrowserClipDto,
  ) {
    return this._competitorsService.ingestBrowserClip(org.id, body);
  }

  @Post('/import/bulk')
  importBulk(
    @GetOrgFromRequest() org: Organization,
    @Body() body: BulkImportCompetitorItemsDto,
  ) {
    return this._competitorsService.ingestBulkManual(org.id, body);
  }
}
