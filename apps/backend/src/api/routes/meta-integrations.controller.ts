import {
  Body,
  Controller,
  Header,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsISO8601, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import type { Organization, User } from '@prisma/client';
import { MetaChannelVerificationService } from '@postmill-ai/nestjs-libraries/integrations/meta-channel-verification.service';
import { MetaDraftPublishService } from '@postmill-ai/nestjs-libraries/integrations/meta-draft-publish.service';
import { DRAFT_COMMAND_ID } from '@postmill-ai/nestjs-libraries/database/prisma/content-drafts/content-draft-material';
import { GetOrgFromRequest } from '@postmill-ai/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@postmill-ai/nestjs-libraries/user/user.from.request';
import { OrgRbacGuard } from '@postmill-ai/backend/services/auth/rbac/org-rbac.guard';
import { RequirePermission } from '@postmill-ai/backend/services/auth/rbac/require-permission.decorator';

class MetaVerifyTokensDto {
  @IsOptional()
  @IsString()
  @MaxLength(4096)
  accessToken?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4096)
  userAccessToken?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4096)
  pageAccessToken?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  pageId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  configId?: string;
}

class MetaConnectTokenDto {
  @IsOptional()
  @IsString()
  @MaxLength(128)
  pageId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4096)
  accessToken?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4096)
  pageAccessToken?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4096)
  userAccessToken?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  configId?: string;
}

class MetaPublishApprovedDraftDto {
  @IsOptional()
  @IsString()
  @MaxLength(128)
  integrationId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ArrayUnique()
  @IsString({ each: true })
  integrationIds?: string[];

  @Matches(DRAFT_COMMAND_ID)
  commandId!: string;

  @IsBoolean()
  confirmPublish!: boolean;

  @IsOptional()
  @IsISO8601()
  scheduledAt?: string;
}

@ApiExcludeController()
@Controller('/integrations/meta')
@UseGuards(OrgRbacGuard)
export class MetaIntegrationsController {
  constructor(
    private readonly meta: MetaChannelVerificationService,
    private readonly metaPublish: MetaDraftPublishService,
  ) {}

  @Post('/token/verify')
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @Header('Cache-Control', 'private, no-store')
  @RequirePermission('channels', 'manage')
  verifyTokens(
    @GetOrgFromRequest() org: Organization,
    @Body() body: MetaVerifyTokensDto,
  ) {
    return this.meta.verifyTokens(org.id, body);
  }

  @Post('/token/connect')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Header('Cache-Control', 'private, no-store')
  @RequirePermission('channels', 'manage')
  connectManualToken(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: MetaConnectTokenDto,
  ) {
    return this.meta.connectWithManualToken(org.id, user.id, body);
  }

  @Post('/:id/verify')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Header('Cache-Control', 'private, no-store')
  @RequirePermission('channels', 'manage')
  verifyChannel(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
  ) {
    return this.meta.verifyConnectedChannel(org.id, id);
  }

  @Post('/:id/read-only-sync')
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @Header('Cache-Control', 'private, no-store')
  @RequirePermission('channels', 'manage')
  readOnlySync(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
  ) {
    return this.meta.readOnlySync(org.id, id);
  }

  @Post('/drafts/:draftId/reviews/:reviewId/publish')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Header('Cache-Control', 'private, no-store')
  @RequirePermission('posts', 'manage')
  publishApprovedReview(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('draftId') draftId: string,
    @Param('reviewId') reviewId: string,
    @Body() body: MetaPublishApprovedDraftDto,
  ) {
    return this.metaPublish.publishApprovedReview(org.id, draftId, reviewId, user.id, body);
  }

  @Post('/drafts/:draftId/reviews/:reviewId/metrics/sync')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Header('Cache-Control', 'private, no-store')
  @RequirePermission('posts', 'manage')
  syncReviewMetrics(
    @GetOrgFromRequest() org: Organization,
    @Param('draftId') draftId: string,
    @Param('reviewId') reviewId: string,
  ) {
    return this.metaPublish.syncReviewMetrics(org.id, draftId, reviewId);
  }
}
