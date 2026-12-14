
import {
  Body, Controller, DefaultValuePipe, Get, Header, Param, ParseEnumPipe, ParseIntPipe, ParseUUIDPipe, Post, Put, Query,
  StreamableFile, UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  ArrayMaxSize, ArrayUnique, IsArray, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min,
  ValidateIf,
} from 'class-validator';
import { ContentDraftReviewStatus, Organization, User } from '@prisma/client';
import type { Readable } from 'node:stream';
import {
  DRAFT_COMMAND_ID, DRAFT_MAX_ATTACHMENTS, type DraftReviewQueue,
} from '@postmill-ai/nestjs-libraries/database/prisma/content-drafts/content-draft-material';
import { ContentDraftService } from '@postmill-ai/nestjs-libraries/database/prisma/content-drafts/content-draft.service';
import { MarketingCoreAiService } from '@postmill-ai/nestjs-libraries/ai/marketing-core/marketing-core-ai.service';
import { GetOrgFromRequest } from '@postmill-ai/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@postmill-ai/nestjs-libraries/user/user.from.request';
import { OrgRbacGuard } from '@postmill-ai/backend/services/auth/rbac/org-rbac.guard';
import { RequirePermission } from '@postmill-ai/backend/services/auth/rbac/require-permission.decorator';

class DraftTextDto {
  @IsString()
  @MaxLength(65536)
  content!: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  brandId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  campaignId?: string | null;

  @ValidateIf((_, value) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(DRAFT_MAX_ATTACHMENTS)
  @ArrayUnique()
  @Matches(/^[A-Za-z0-9_-]{1,128}$/, { each: true })
  attachmentIds?: string[];
}

class CreateContentDraftDto extends DraftTextDto {
  @ValidateIf((_, value) => value !== undefined)
  @Matches(/^[A-Za-z0-9_-]{1,128}$/)
  plannedItemId?: string;

  @Matches(DRAFT_COMMAND_ID)
  commandId!: string;
}

class SaveContentDraftDto extends DraftTextDto {
  @ValidateIf((_, value) => value !== undefined)
  @Matches(DRAFT_COMMAND_ID)
  aiExecutionId?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(2147483646)
  restoreCaptionRevision?: number;

  @IsInt()
  @Min(1)
  @Max(2147483646)
  revision!: number;
}

class SubmitDraftReviewDto {
  @IsInt()
  @Min(1)
  @Max(2147483647)
  revision!: number;

  @Matches(DRAFT_COMMAND_ID)
  commandId!: string;

  @IsOptional()
  @Matches(/^[A-Za-z0-9_-]{1,128}$/)
  targetId?: string | null;
}

class SubmitDraftComponentReviewDto {
  @IsInt()
  @Min(1)
  @Max(2147483647)
  revision!: number;

  @Matches(DRAFT_COMMAND_ID)
  commandId!: string;

  @ValidateIf((_, value) => value !== undefined)
  @Matches(/^[A-Za-z0-9_-]{1,128}$/)
  fileId?: string;

  @IsOptional()
  @Matches(/^[A-Za-z0-9_-]{1,128}$/)
  expectedPreviousReviewId?: string | null;
}

class DecideDraftReviewDto {
  @IsIn(['APPROVE', 'REQUEST_CHANGES'])
  decision!: 'APPROVE' | 'REQUEST_CHANGES';

  @IsOptional()
  @IsString()
  @MaxLength(4096)
  reason?: string;

  @ValidateIf((_, value) => value !== undefined)
  @Matches(/^(caption|file:[A-Za-z0-9_-]{1,128})$/)
  changeTarget?: string;
}

class RecordDraftReceiptDto {
  @IsString()
  @MaxLength(2048)
  url!: string;
}

class CreateDraftTargetDto extends RecordDraftReceiptDto {
  @IsString()
  @MaxLength(128)
  name!: string;

  @IsIn(['MANUAL', 'FACEBOOK_GROUP'])
  kind!: 'MANUAL' | 'FACEBOOK_GROUP';
}

class StudioTextDto {
  @Matches(DRAFT_COMMAND_ID)
  commandId!: string;

  @IsInt()
  @Min(1)
  @Max(2147483647)
  revision!: number;

  @IsIn(['AI_DRAFT', 'AI_REFINE', 'AI_REWORK'])
  task!: 'AI_DRAFT' | 'AI_REFINE' | 'AI_REWORK';

  @IsOptional()
  @Matches(DRAFT_COMMAND_ID)
  slotId?: string;

  @IsOptional()
  @Matches(DRAFT_COMMAND_ID)
  expectedPreviousReviewId?: string;

  @IsString()
  @MaxLength(4096)
  instructions!: string;
}

class StudioImageDto {
  @Matches(DRAFT_COMMAND_ID)
  commandId!: string;

  @IsString()
  @MaxLength(4096)
  prompt!: string;

  @IsOptional()
  @Matches(/^[A-Za-z0-9_-]{1,128}$/)
  brandId?: string;

  @IsOptional()
  @Matches(/^[A-Za-z0-9_-]{1,128}$/)
  draftId?: string;

  @IsOptional()
  @Matches(DRAFT_COMMAND_ID)
  slotId?: string;

  @IsOptional()
  @Matches(DRAFT_COMMAND_ID)
  expectedPreviousReviewId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  feedbackReason?: string;

  @Matches(/^\d{1,2}(?:\.\d)?:\d{1,2}(?:\.\d)?$/)
  aspectRatio!: string;

  @IsIn(['512', '768', '1K', '1.5K', '2K'])
  resolution!: string;

  @IsIn(['png', 'jpeg', 'webp'])
  format!: 'png' | 'jpeg' | 'webp';
}

class StudioModelSettingsDto {
  @Matches(/^[a-z0-9][a-z0-9_.-]{0,63}\/[a-z0-9][a-z0-9_.-]{0,127}$/)
  textModel!: string;

  @Matches(/^[a-z0-9][a-z0-9_.-]{0,63}\/[a-z0-9][a-z0-9_.-]{0,127}$/)
  imageModel!: string;
}
function attachmentDisposition(name: string, inline: boolean) {
  const encoded = encodeURIComponent(Buffer.from(name).toString());
  return (inline ? 'inline' : 'attachment') + "; filename*=UTF-8''" + encoded.replace(/['()*]/g, (char) =>
    '%' + char.charCodeAt(0).toString(16).toUpperCase(),
  );
}

// Studio's cookie-authenticated editor contract is private to the web app.
@ApiExcludeController()
@Controller('/content-drafts')
@UseGuards(OrgRbacGuard)
export class ContentDraftsController {
  constructor(
    private readonly drafts: ContentDraftService,
    private readonly studioAi: MarketingCoreAiService,
  ) {}

  @Get('/')
  @RequirePermission('posts', 'read')
  list(
    @GetOrgFromRequest() org: Organization,
    @Query('page', new DefaultValuePipe(0), ParseIntPipe) page: number,
    @Query('campaignId') campaignId?: string,
  ) {
    return this.drafts.list(org.id, page, campaignId);
  }

  @Get('/manual-targets')
  @RequirePermission('posts', 'read')
  manualTargets(
    @GetOrgFromRequest() org: Organization,
    @Query('page', new DefaultValuePipe(0), ParseIntPipe) page: number,
  ) {
    return this.drafts.manualTargets(org.id, page);
  }

  @Post('/manual-targets')
  @RequirePermission('posts', 'manage')
  createManualTarget(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: CreateDraftTargetDto,
  ) {
    return this.drafts.createManualTarget(org.id, user.id, body);
  }

  @Get('/reviews')
  @RequirePermission('posts', 'read')
  reviewQueue(
    @GetOrgFromRequest() org: Organization,
    @Query('page', new DefaultValuePipe(0), ParseIntPipe) page: number,
    @Query('status', new ParseEnumPipe(ContentDraftReviewStatus, { optional: true })) status?: ContentDraftReviewStatus,
    @Query('queue') queue?: DraftReviewQueue,
  ) {
    const allowedQueues: ReadonlySet<string> = new Set(['ALL', 'HUMAN', 'AI', 'HYBRID', 'PACKAGE', 'CHANGES_REQUESTED']);
    const safeQueue = queue && allowedQueues.has(queue) ? queue : undefined;
    return this.drafts.reviews(org.id, undefined, page, status, safeQueue);
  }

  @Get('/my-work')
  @RequirePermission('posts', 'read')
  myWork(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
  ) {
    return this.drafts.myWork(org.id, user.id);
  }

  @Get('/production-overview')
  @RequirePermission('posts', 'read')
  productionOverview(@GetOrgFromRequest() org: Organization) {
    return this.drafts.productionOverview(org.id);
  }

  @Get('/ai-models')
  @RequirePermission('ai-config', 'read')
  studioAiModels(@GetOrgFromRequest() org: Organization) {
    return this.studioAi.settings(org.id);
  }

  @Get('/ai-models/catalog')
  @RequirePermission('ai-config', 'read')
  studioAiCatalog(@GetOrgFromRequest() org: Organization) {
    return this.studioAi.discoverModels(org.id);
  }

  @Put('/ai-models')
  @RequirePermission('ai-config', 'update')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  setStudioAiModels(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: StudioModelSettingsDto,
  ) {
    return this.studioAi.updateSettings(org.id, user.id, body.textModel, body.imageModel);
  }

  @Get('/ai-executions')
  @RequirePermission('ai-config', 'read')
  @Header('Cache-Control', 'private, no-store')
  listStudioAiExecutions(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
  ) {
    return this.studioAi.listExecutions(org.id, user.id, true, limit);
  }

  @Get('/ai-executions/:id')
  @RequirePermission('posts', 'read')
  @Header('Cache-Control', 'private, no-store')
  studioAiExecution(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
  ) {
    return this.studioAi.status(org.id, user.id, id);
  }

  @Post('/ai-executions/:id/reconcile')
  @RequirePermission('posts', 'update')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  reconcileStudioAiExecution(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
  ) {
    return this.studioAi.reconcile(org.id, user.id, id);
  }

  @Post('/ai-executions/:id/reconcile-org')
  @RequirePermission('ai-config', 'update')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  reconcileOrgStudioAiExecution(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
  ) {
    return this.studioAi.reconcile(org.id, user.id, id, true);
  }

  @Post('/ai-images')
  @RequirePermission('media', 'create')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  generateStudioImage(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: StudioImageDto,
  ) {
    return this.studioAi.generateImage(org.id, user.id, body);
  }

  @Post('/:id/ai-suggestions')
  @RequirePermission('posts', 'update')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  suggestDraftText(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: StudioTextDto,
  ) {
    return this.studioAi.suggest(org.id, user.id, id, body);
  }
  @Get('/:id')
  @RequirePermission('posts', 'read')
  read(@GetOrgFromRequest() org: Organization, @Param('id') id: string) {
    return this.drafts.read(org.id, id);
  }

  @Post('/')
  @RequirePermission('posts', 'create')
  create(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() { commandId, ...draft }: CreateContentDraftDto,
  ) {
    return this.drafts.create(org.id, user.id, commandId, draft);
  }

  @Put('/:id')
  @RequirePermission('posts', 'update')
  save(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() { revision, ...draft }: SaveContentDraftDto,
  ) {
    return this.drafts.save(org.id, id, revision, draft, user.id);
  }

  @Get('/:id/versions')
  @RequirePermission('posts', 'read')
  versions(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Query('page', new DefaultValuePipe(0), ParseIntPipe) page: number,
  ) {
    return this.drafts.versions(org.id, id, page);
  }

  @Get('/:id/reviews')
  @RequirePermission('posts', 'read')
  reviews(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Query('page', new DefaultValuePipe(0), ParseIntPipe) page: number,
    @Query('status', new ParseEnumPipe(ContentDraftReviewStatus, { optional: true })) status?: ContentDraftReviewStatus,
  ) {
    return this.drafts.reviews(org.id, id, page, status);
  }

  @Post('/:id/reviews')
  @RequirePermission('posts', 'update')
  submitReview(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: SubmitDraftReviewDto,
  ) {
    return this.drafts.submitReview(org.id, id, user.id, body);
  }

  @Post('/:id/component-reviews/:slotId')
  @RequirePermission('posts', 'update')
  submitComponentReview(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Param('slotId', new ParseUUIDPipe({ version: '4' })) slotId: string,
    @Body() body: SubmitDraftComponentReviewDto,
  ) {
    return this.drafts.submitComponentReview(org.id, id, slotId, user.id, body);
  }

  @Post('/:id/reviews/:reviewId/decision')
  @RequirePermission('posts', 'manage')
  decideReview(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Param('reviewId') reviewId: string,
    @Body() body: DecideDraftReviewDto,
  ) {
    return this.drafts.decideReview(org.id, id, reviewId, user.id, body);
  }

  @Post('/:id/reviews/:reviewId/manual-receipt')
  @RequirePermission('posts', 'manage')
  reportManualReceipt(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Param('reviewId') reviewId: string,
    @Body() body: RecordDraftReceiptDto,
  ) {
    return this.drafts.reportManualReceipt(org.id, id, reviewId, user.id, body.url);
  }

  @Get('/:id/reviews/:reviewId/handoff')
  @RequirePermission('posts', 'read')
  @Header('Cache-Control', 'private, no-store')
  readHandoff(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Param('reviewId') reviewId: string,
  ) {
    return this.drafts.readHandoff(org.id, id, reviewId);
  }

  @Get('/:id/attachments/:fileId')
  @RequirePermission('posts', 'read')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async draftAttachment(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Param('fileId') fileId: string,
    @Query('inline') inline?: string,
  ) {
    const { stream, asset } = await this.drafts.downloadDraftAttachment(org.id, id, fileId);
    return this.attachmentFile(stream, asset, inline);
  }

  @Get('/:id/versions/:revision/attachments/:fileId')
  @RequirePermission('posts', 'read')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async versionAttachment(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Param('revision', ParseIntPipe) revision: number,
    @Param('fileId') fileId: string,
    @Query('inline') inline?: string,
  ) {
    const { stream, asset } = await this.drafts.downloadVersionAttachment(org.id, id, revision, fileId);
    return this.attachmentFile(stream, asset, inline);
  }

  @Get('/:id/reviews/:reviewId/attachments/:fileId')
  @RequirePermission('posts', 'read')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async reviewAttachment(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Param('reviewId') reviewId: string,
    @Param('fileId') fileId: string,
    @Query('inline') inline?: string,
  ) {
    const { stream, asset } = await this.drafts.downloadReviewAttachment(org.id, id, reviewId, fileId);
    return this.attachmentFile(stream, asset, inline);
  }

  private attachmentFile(
    stream: Readable, asset: { mime: string; size: number; name: string }, inline?: string,
  ) {
    return new StreamableFile(stream, {
      type: asset.mime,
      length: asset.size,
      disposition: attachmentDisposition(asset.name, inline === '1'),
    });
  }
}
