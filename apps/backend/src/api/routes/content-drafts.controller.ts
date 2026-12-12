
import {
  Body, Controller, DefaultValuePipe, Get, Header, Param, ParseIntPipe, Post, Put, Query,
  StreamableFile, UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import {
  ArrayMaxSize, ArrayUnique, IsArray, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min,
  ValidateIf,
} from 'class-validator';
import { Organization, User } from '@prisma/client';
import type { Readable } from 'node:stream';
import {
  DRAFT_COMMAND_ID, DRAFT_MAX_ATTACHMENTS,
} from '@postmill-ai/nestjs-libraries/database/prisma/content-drafts/content-draft-material';
import { ContentDraftService } from '@postmill-ai/nestjs-libraries/database/prisma/content-drafts/content-draft.service';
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
  @Matches(DRAFT_COMMAND_ID)
  commandId!: string;
}

class SaveContentDraftDto extends DraftTextDto {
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

class DecideDraftReviewDto {
  @IsIn(['APPROVE', 'REQUEST_CHANGES'])
  decision!: 'APPROVE' | 'REQUEST_CHANGES';

  @IsOptional()
  @IsString()
  @MaxLength(4096)
  reason?: string;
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
  constructor(private readonly drafts: ContentDraftService) {}

  @Get('/')
  @RequirePermission('posts', 'read')
  list(
    @GetOrgFromRequest() org: Organization,
    @Query('page', new DefaultValuePipe(0), ParseIntPipe) page: number,
  ) {
    return this.drafts.list(org.id, page);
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
  ) {
    return this.drafts.reviews(org.id, undefined, page);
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
  ) {
    return this.drafts.reviews(org.id, id, page);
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
